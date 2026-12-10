import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnCodex } from "./spawn.js";
import { FakeChild, fakeSpawn, scriptedServer } from "../../../test/fake-codex.js";
import { LISTER_TIMEOUT_MS } from "../../discovery/sync.js";
import { ProviderUnavailableError } from "../types.js";
import { AppServerClient, AppServerError, ARGS, DEADLINE_MS, GRACE_MS, WORST_CASE_MS, withAppServer } from "./app-server.js";

const SENTINEL = "SENTINEL fix my secret login flow";
const CODEX = "/opt/jarbas-test/bin/codex";
const FAST = { command: CODEX, deadlineMs: 1000, graceMs: 20 };

function start(child: FakeChild, extra: { deadlineMs?: number; graceMs?: number } = {}): AppServerClient {
  return AppServerClient.start({ ...FAST, ...extra, spawnProcess: fakeSpawn(child).spawnProcess });
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  return promise.then(() => new Error("did not fail"), (error: unknown) => error as Error);
}

describe("the spawn command", () => {
  it("is exactly the given absolute command with the app-server arguments and plugins switched off", async () => {
    const child = new FakeChild();
    const { spawnProcess, calls } = fakeSpawn(child);
    await withAppServer({ ...FAST, spawnProcess }, async () => undefined);
    expect(calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
    expect(ARGS).toEqual(["app-server", "-c", "features.plugins=false"]);
  });

  it("fails loudly under test when no spawn is injected, because the real spawn module is replaced", () => {
    expect(() => AppServerClient.start({ command: CODEX })).toThrow(new AppServerError("E_SPAWN"));
    expect(vi.mocked(spawnCodex)).toHaveBeenCalledExactlyOnceWith(CODEX, ["app-server", "-c", "features.plugins=false"]);
    vi.mocked(spawnCodex).mockClear(); // The global guard in test/setup.ts fails any test that leaves a call behind.
  });
});

describe("handshake and requests", () => {
  it("sends initialize first, and initialized only after the initialize result", async () => {
    const child = new FakeChild();
    const client = start(child);
    const handshake = client.initialize("9.9.9");
    await new Promise((resolve) => setImmediate(resolve));
    expect(child.received).toEqual([{ id: 1, method: "initialize", params: { clientInfo: { name: "jarbas", version: "9.9.9" } } }]);
    child.send({ id: 1, result: { userAgent: "fake" } });
    await handshake;
    await new Promise((resolve) => setImmediate(resolve));
    expect(child.received).toEqual([
      { id: 1, method: "initialize", params: { clientInfo: { name: "jarbas", version: "9.9.9" } } },
      { method: "initialized" },
    ]);
    await client.close();
  });

  it("matches replies to requests by id, even when they arrive out of order", async () => {
    const child = new FakeChild();
    const client = start(child);
    const first = client.request("a", {});
    const second = client.request("b", {});
    await new Promise((resolve) => setImmediate(resolve));
    child.send({ id: 2, result: "second" });
    child.send({ id: 1, result: "first" });
    expect(await Promise.all([first, second])).toEqual(["first", "second"]);
    await client.close();
  });

  it("ignores notifications, non-JSON lines, JSON that is not an object, unknown ids, and reads lines split across chunks", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    await new Promise((resolve) => setImmediate(resolve));
    child.send({ method: "thread/started", params: { note: SENTINEL } });
    child.sendRaw(`tracing: ${SENTINEL}\n`);
    child.sendRaw("[1,2]\n\n42\nnull\n");
    child.send({ id: 99, result: "nobody asked" });
    child.sendRaw('{"id":1,"res');
    child.sendRaw('ult":{"ok":true}}\n');
    expect(await pending).toEqual({ ok: true });
    await client.close();
  });

  it("reads multi-byte characters split across chunks", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    await new Promise((resolve) => setImmediate(resolve));
    const bytes = Buffer.from(`${JSON.stringify({ id: 1, result: "café \u{1F600}" })}\n`);
    child.stdout.write(bytes.subarray(0, 18));
    child.stdout.write(bytes.subarray(18));
    expect(await pending).toBe("café \u{1F600}");
    await client.close();
  });

  it("answers a server request with an error object and keeps going", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    await new Promise((resolve) => setImmediate(resolve));
    child.send({ id: "srv-1", method: "item/tool/call", params: { prompt: SENTINEL } });
    child.send({ id: 7, method: "other" });
    child.send({ id: 1, result: "done" });
    expect(await pending).toBe("done");
    await new Promise((resolve) => setImmediate(resolve));
    const replies = child.received.filter((message) => message.method === undefined);
    expect(replies).toEqual([
      { id: "srv-1", error: { code: -32601, message: expect.any(String) } },
      { id: 7, error: { code: -32601, message: expect.any(String) } },
    ]);
    expect(JSON.stringify(child.received)).not.toContain(SENTINEL);
    await client.close();
  });

  it("rejects with a fixed error, never the server's text, on an error reply", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => self.send({ id: message.id, error: { code: -32000, message: SENTINEL } });
    const client = start(child);
    const error = await failure(client.request("a", {}));
    expect(error).toBeInstanceOf(AppServerError);
    expect(error).toMatchObject({ name: "AppServerError", code: "E_SERVER_ERROR", message: "codex app-server returned an error" });
    expect(JSON.stringify(error) + error.message + String(error.stack)).not.toContain(SENTINEL);
    await client.close();
  });

  it("treats a null error field as no error", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => self.send({ id: message.id, result: 5, error: null });
    const client = start(child);
    expect(await client.request("a", {})).toBe(5);
    await client.close();
  });

  it("discards stderr without reading it, even when it quotes input", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => { self.stderr.write(`trace: ${SENTINEL}\n`); self.send({ id: message.id, result: "ok" }); };
    const client = start(child);
    expect(await client.request("a", {})).toBe("ok");
    await new Promise((resolve) => setImmediate(resolve));
    expect(child.stderr.readableFlowing).toBe(true);
    expect(child.stderr.readableLength).toBe(0);
    await client.close();
  });

  it("searches only the newly appended text for a newline", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    await new Promise((resolve) => setImmediate(resolve));
    const original = String.prototype.indexOf;
    const fromIndexes: number[] = [];
    const spy = vi.spyOn(String.prototype, "indexOf").mockImplementation(function (this: string, search: string, from?: number) {
      if (search === "\n" && this.length >= 1000) fromIndexes.push(from ?? 0);
      return original.call(this, search, from);
    });
    try {
      for (let chunk = 0; chunk < 3; chunk += 1) { child.sendRaw("x".repeat(1000)); await new Promise((resolve) => setImmediate(resolve)); }
      child.sendRaw('\n{"id":1,"result":"done"}\n');
      expect(await pending).toBe("done");
    } finally {
      spy.mockRestore();
    }
    expect(fromIndexes.slice(0, 4)).toEqual([0, 1000, 2000, 3000]);
    await client.close();
  });

  it("fails the connection when one line grows without end", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    child.sendRaw("x".repeat(17 * 1024 * 1024));
    expect(await failure(pending)).toMatchObject({ code: "E_PROTOCOL" });
    await client.close();
  });
});

describe("failures", () => {
  it("rejects pending requests, with a fixed error, when the child exits early", async () => {
    const child = new FakeChild();
    child.onMessage = (_message, self) => { self.stderr.write(SENTINEL); self.exit(1); };
    const client = start(child);
    const error = await failure(client.request("a", {}));
    expect(error).toMatchObject({ code: "E_EXIT", message: "codex app-server exited before it answered" });
    expect(await failure(client.request("b", {}))).toBe(error);
    expect(error.message).not.toContain(SENTINEL);
    await client.close();
  });

  it("surfaces ENOENT as ProviderUnavailableError, and close() does not hang", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    child.emit("error", Object.assign(new Error(`spawn codex ENOENT ${SENTINEL}`), { code: "ENOENT" }));
    const error = await failure(pending);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(error.message).not.toContain(SENTINEL);
    await client.close();
    expect(child.signals).toEqual([]);
  });

  it("survives a second error event, and any later one, without throwing out of the emitter, and fails once with the first", async () => {
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    child.emit("error", Object.assign(new Error("spawn codex EACCES"), { code: "EACCES" }));
    expect(await failure(pending)).toMatchObject({ code: "E_SPAWN" });
    expect(() => child.emit("error", Object.assign(new Error("EPERM"), { code: "EPERM" }))).not.toThrow(); // With a `once` listener, this second emit would throw.
    expect(() => child.emit("error", new Error("EIO"))).not.toThrow();
    expect(await failure(client.request("b", {}))).toMatchObject({ code: "E_SPAWN" });
    await client.close();
  });

  it("treats an ENOENT thrown by spawn itself the same way", () => {
    const spawnProcess = () => { throw Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" }); };
    expect(() => AppServerClient.start({ command: CODEX, spawnProcess })).toThrow(ProviderUnavailableError);
  });

  it("maps any other spawn failure to a fixed error", async () => {
    const throwing = () => { throw Object.assign(new Error(SENTINEL), { code: "EACCES" }); };
    expect(() => AppServerClient.start({ command: CODEX, spawnProcess: throwing })).toThrow(new AppServerError("E_SPAWN"));
    const child = new FakeChild();
    const client = start(child);
    const pending = client.request("a", {});
    child.emit("error", Object.assign(new Error(SENTINEL), { code: "EACCES" }));
    const error = await failure(pending);
    expect(error).toMatchObject({ code: "E_SPAWN", message: "codex app-server could not be started" });
    expect(error.message).not.toContain(SENTINEL);
    await client.close();
  });

  it("rejects at the deadline with a fixed error, and close() still stops the child", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    const client = start(child, { deadlineMs: 20 });
    const error = await failure(client.request("a", {}));
    expect(error).toMatchObject({ code: "E_TIMEOUT", message: "codex app-server did not answer in time" });
    await client.close();
    expect(child.stdin.writableEnded).toBe(true);
    expect(child.signals).toEqual(["SIGTERM"]);
  });

  it("rejects a request after close() with a fixed error instead of never settling, even when the child survives", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM").add("SIGKILL");
    const client = start(child);
    await client.close();
    const error = await failure(client.request("a", {}));
    expect(error).toMatchObject({ code: "E_CLOSED", message: "codex app-server client was already closed" });
    expect(child.received).toEqual([]);
  });

  it("does not write to a child whose stdin has ended", async () => {
    const child = new FakeChild();
    const client = start(child);
    await client.close();
    const error = await failure(client.request("a", {}));
    expect(error.message).toBe("codex app-server exited before it answered");
    expect(child.received).toEqual([]);
  });
});

describe("close", () => {
  it("ends stdin and waits for the child, with no signal when it exits on its own", async () => {
    const child = new FakeChild();
    const client = start(child);
    await client.close();
    expect(child.stdin.writableEnded).toBe(true);
    expect(child.exitCode).toBe(0);
    expect(child.signals).toEqual([]);
  });

  it("sends SIGTERM when the child ignores the closed stdin", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    await start(child).close();
    expect(child.signals).toEqual(["SIGTERM"]);
    expect(child.exitCode).not.toBeNull();
  });

  it("escalates to SIGKILL when the child also ignores SIGTERM", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM");
    await start(child).close();
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(child.exitCode).not.toBeNull();
  });

  it("still resolves when the child survives SIGKILL, and may be called twice", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM").add("SIGKILL");
    const client = start(child);
    const first = client.close();
    expect(client.close()).toBe(first);
    await first;
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("waits the grace period before signalling a slow child", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    const client = start(child, { graceMs: 60 });
    const closing = client.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(child.signals).toEqual([]);
    child.exit(0);
    await closing;
    expect(child.signals).toEqual([]);
  });

  it("ignores an error event that follows our own signal", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM");
    const closing = start(child).close();
    await new Promise((resolve) => setTimeout(resolve, 30));
    child.emit("error", new Error("kill failed"));
    await closing;
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });
});

describe("withAppServer", () => {
  it("closes the child after success", async () => {
    const child = scriptedServer(() => ({}));
    const value = await withAppServer({ ...FAST, spawnProcess: fakeSpawn(child).spawnProcess }, async (client) => { await client.initialize("1"); return "done"; });
    expect(value).toBe("done");
    expect(child.stdin.writableEnded).toBe(true);
    expect(child.exitCode).toBe(0);
  });

  it("closes the child, escalating if needed, when the callback fails, and rethrows the original error", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    const boom = new Error("callback failed");
    await expect(withAppServer({ ...FAST, spawnProcess: fakeSpawn(child).spawnProcess }, async () => { throw boom; })).rejects.toBe(boom);
    expect(child.signals).toEqual(["SIGTERM"]);
    expect(child.exitCode).not.toBeNull();
  });

  it("does not close early: a reply in flight is still received before stdin ends", async () => {
    const order: string[] = [];
    const child = new FakeChild();
    child.onMessage = (message, self) => { order.push("request"); setTimeout(() => { order.push("reply"); self.send({ id: message.id, result: 1 }); }, 20); };
    child.stdin.on("end", () => order.push("stdin ended"));
    await withAppServer({ ...FAST, spawnProcess: fakeSpawn(child).spawnProcess }, async (client) => { await client.request("a", {}); });
    expect(order).toEqual(["request", "reply", "stdin ended"]);
  });
});

describe("optional params, the usage-unavailable reply, and the abort signal", () => {
  it("sends no `params` key for a request without params, and keeps an empty object when one is given", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => self.send({ id: message.id, result: null });
    const client = start(child);
    await client.request("a");
    await client.request("b", {});
    expect(child.received).toEqual([{ id: 1, method: "a" }, { id: 2, method: "b", params: {} }]);
    await client.close();
  });

  it("tells apart only code -32600 with the reason `usageUnavailable`, never by the message, and keeps the fixed text", async () => {
    for (const [error, code] of [
      [{ code: -32600, message: SENTINEL, data: { reason: "usageUnavailable" } }, "E_UNAVAILABLE"],
      [{ code: -32600, message: "usageUnavailable", data: { reason: SENTINEL } }, "E_SERVER_ERROR"],
      [{ code: -32000, message: SENTINEL, data: { reason: "usageUnavailable" } }, "E_SERVER_ERROR"],
      [{ code: -32600, message: SENTINEL }, "E_SERVER_ERROR"],
    ] as const) {
      const child = new FakeChild();
      child.onMessage = (message, self) => self.send({ id: message.id, error });
      const client = start(child);
      const failed = await failure(client.request("a"));
      expect(failed, JSON.stringify(error)).toEqual(new AppServerError(code));
      expect(String(failed.stack) + failed.message).not.toContain(SENTINEL);
      await client.close();
    }
  });

  it("on abort fails what is pending and sends SIGTERM at once, then removes its listener when the child has gone", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const client = AppServerClient.start({ ...FAST, signal: controller.signal, spawnProcess: fakeSpawn(child).spawnProcess });
    const pending = failure(client.request("a"));
    controller.abort();
    expect(await pending).toEqual(new AppServerError("E_ABORTED"));
    expect(child.signals).toEqual(["SIGTERM"]);
    await client.close();
    expect(child.exitCode).not.toBeNull();
  });

  it("drops its abort listener when the child exits, so a later abort does nothing", async () => {
    const child = scriptedServer(() => ({}));
    const controller = new AbortController();
    await withAppServer({ ...FAST, signal: controller.signal, spawnProcess: fakeSpawn(child).spawnProcess }, async (client) => { await client.initialize("1"); });
    controller.abort();
    expect(child.signals).toEqual([]);
  });

  it("starts nothing when the signal is already aborted", () => {
    const { spawnProcess, calls } = fakeSpawn(new FakeChild());
    expect(() => AppServerClient.start({ ...FAST, signal: AbortSignal.abort(), spawnProcess })).toThrow(new AppServerError("E_ABORTED"));
    expect(calls).toEqual([]);
  });
});

describe("the exit handler", () => {
  const hookFor = (): EventEmitter => new EventEmitter();
  const begin = (child: FakeChild, hook: EventEmitter): AppServerClient => AppServerClient.start({ ...FAST, processHook: hook, spawnProcess: fakeSpawn(child).spawnProcess });

  it("is registered while the child lives, and SIGKILLs it when the process exits", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGKILL");
    const hook = hookFor();
    const client = begin(child, hook);
    expect(hook.listenerCount("exit")).toBe(1);
    hook.emit("exit");
    expect(child.signals).toEqual(["SIGKILL"]);
    child.ignored.clear();
    child.exit(0);
    expect(hook.listenerCount("exit")).toBe(0);
    await client.close();
  });

  it("also kills the child on SIGHUP and SIGTERM, then removes its handlers and sends the signal on", async () => {
    for (const signal of ["SIGHUP", "SIGTERM"] as const) {
      const raised = vi.spyOn(process, "kill").mockImplementation(() => true);
      const child = new FakeChild();
      child.exitOnStdinEnd = false;
      child.ignored.add("SIGKILL");
      const hook = hookFor();
      const client = begin(child, hook);
      expect(hook.listenerCount(signal)).toBe(1);
      hook.emit(signal);
      expect(child.signals).toEqual(["SIGKILL"]);
      expect(raised).toHaveBeenCalledExactlyOnceWith(process.pid, signal);
      expect(hook.listenerCount("exit") + hook.listenerCount("SIGHUP") + hook.listenerCount("SIGTERM")).toBe(0);
      raised.mockRestore();
      child.ignored.clear();
      child.exit(0);
      await client.close();
    }
  });

  it("removes the signal handlers when the child exits", async () => {
    const child = new FakeChild();
    const hook = hookFor();
    const client = begin(child, hook);
    await client.close();
    expect(hook.listenerCount("SIGHUP")).toBe(0);
    expect(hook.listenerCount("SIGTERM")).toBe(0);
  });

  it("is removed when the child exits, however that happens", async () => {
    const scenarios: [string, (child: FakeChild, client: AppServerClient) => Promise<void>][] = [
      ["a clean close", async (_child, client) => { await client.close(); }],
      ["a deadline", async (child, client) => { child.exitOnStdinEnd = false; await failure(client.request("a", {})); await client.close(); }],
      ["a crash", async (child, client) => { const pending = failure(client.request("a", {})); child.exit(1); await pending; }],
      ["a spawn error", async (child) => { child.emit("error", Object.assign(new Error("x"), { code: "ENOENT" })); }],
    ];
    for (const [, scenario] of scenarios) {
      const child = new FakeChild();
      const hook = hookFor();
      const client = begin(child, hook);
      await scenario(child, client);
      await client.close();
      expect(hook.listenerCount("exit")).toBe(0);
    }
  });

  it("does not leak listeners across many listings, on success and on failure", async () => {
    const hook = hookFor();
    const before = hook.listenerCount("exit");
    for (let run = 0; run < 40; run += 1) {
      const child = run % 2 === 0 ? scriptedServer(() => ({})) : new FakeChild();
      const use = run % 2 === 0
        ? async (client: AppServerClient): Promise<void> => { await client.initialize("1"); }
        : async (): Promise<void> => { throw new Error("boom"); };
      await withAppServer({ ...FAST, processHook: hook, spawnProcess: fakeSpawn(child).spawnProcess }, use).catch(() => undefined);
      expect(child.exitCode).not.toBeNull();
    }
    expect(hook.listenerCount("exit")).toBe(before);
  });

  it("stays registered while a child survives every signal, because it is still alive", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM").add("SIGKILL");
    const hook = hookFor();
    await begin(child, hook).close();
    expect(hook.listenerCount("exit")).toBe(1);
  });
});

describe("timing with the real default constants", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });

  const defaults = (child: FakeChild) => ({ command: CODEX, processHook: new EventEmitter(), spawnProcess: fakeSpawn(child).spawnProcess });
  const realTick = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
  const outer = LISTER_TIMEOUT_MS;

  it("keeps the whole worst case clearly shorter than the provider budget", () => {
    expect(WORST_CASE_MS).toBe(DEADLINE_MS + 3 * GRACE_MS);
    expect(WORST_CASE_MS).toBeLessThanOrEqual(outer - 1000);
  });

  it("SIGKILLs a child that ignores stdin close and SIGTERM before the budget ends, even when closing at the last moment", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM");
    const client = AppServerClient.start(defaults(child));
    await vi.advanceTimersByTimeAsync(DEADLINE_MS - 1);
    const closing = client.close();
    await vi.advanceTimersByTimeAsync(outer - 1 - (DEADLINE_MS - 1));
    await realTick();
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(child.exitCode).not.toBeNull();
    await closing;
  });

  it("on the deadline sends SIGTERM at once and SIGKILL after one grace period, before the budget ends", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM");
    const client = AppServerClient.start(defaults(child));
    const failed = failure(client.request("a", {}));
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    expect(await failed).toMatchObject({ code: "E_TIMEOUT" });
    expect(child.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    await realTick();
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(DEADLINE_MS + GRACE_MS).toBeLessThan(outer);
    expect(child.exitCode).not.toBeNull();
  });

  it("stops a child that survives SIGKILL no later than the worst case, and the exit handler still covers it", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM").add("SIGKILL");
    const defaultsWithHook = defaults(child);
    const client = AppServerClient.start(defaultsWithHook);
    const failed = failure(client.request("a", {}));
    await vi.advanceTimersByTimeAsync(WORST_CASE_MS);
    await failed;
    await client.close();
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(defaultsWithHook.processHook.listenerCount("exit")).toBe(1);
    defaultsWithHook.processHook.emit("exit");
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL", "SIGKILL"]);
  });
});
