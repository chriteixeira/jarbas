import { describe, expect, it, vi } from "vitest";
import { errnoError, scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { DRAIN_MS, GRACE_MS, MAX_OUTPUT_BYTES, ProcessError, runBounded } from "./run-bounded.js";
import type { RunOptions } from "./run-bounded.js";

const COMMAND = "/opt/mirante-test/bin/program";
const ARGS = ["api", "session.list", "--standalone"];

/** Waits on the real event loop (only setTimeout is faked) until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 1000 && !done(); turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
  expect(done()).toBe(true);
}

/** A hook that records the guard's handlers. */
function fakeHook() {
  const live = new Map<string, () => void>();
  return {
    live,
    once: (event: string, listener: () => void) => { live.set(event, listener); },
    off: (event: string, listener: () => void) => { if (live.get(event) === listener) live.delete(event); },
  };
}

function run(reply: Reply, overrides: Partial<Omit<RunOptions, "command" | "spawnProcess">> = {}) {
  const fake = scriptedOpencode(() => reply);
  const hook = fakeHook();
  const result = runBounded({ command: COMMAND, deadlineMs: 1000, spawnProcess: fake.spawnProcess, processHook: hook, ...overrides }, ARGS);
  return { ...fake, hook, result };
}

describe("runBounded", () => {
  it("spawns the given path with the argument array and returns the exit code and stdout", async () => {
    const { result, calls } = run({ stdout: '{"data":[]}', code: 0 });
    expect(await result).toEqual({ code: 0, stdout: '{"data":[]}' });
    expect(calls).toEqual([{ command: COMMAND, args: ARGS }]);
  });

  it("returns a non-zero exit code as data, for the caller to judge", async () => {
    expect(await run({ stdout: "{}", code: 1 }).result).toEqual({ code: 1, stdout: "{}" });
  });

  it("keeps a multi-byte character that is split across two chunks", async () => {
    const bytes = Buffer.from("título é", "utf8");
    const fake = scriptedOpencode(() => ({ hang: true }));
    const result = runBounded({ command: COMMAND, deadlineMs: 1000, spawnProcess: fake.spawnProcess, processHook: fakeHook() }, ARGS);
    const child = fake.children[0];
    child?.stdout.write(bytes.subarray(0, 3));
    child?.stdout.write(bytes.subarray(3));
    child?.exit(0);
    expect((await result).stdout).toBe("título é");
  });

  it("never reads stderr into the result or into an error", async () => {
    const SECRET = "SECRET prompt text /Users/someone/work";
    const ok = await run({ stderr: SECRET, stdout: "{}", code: 1 }).result;
    expect(JSON.stringify(ok)).not.toContain("SECRET");
    const failure = await run({ stderr: SECRET, hang: true }, { deadlineMs: 10, graceMs: 5 }).result.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProcessError);
    expect(JSON.stringify(failure) + String((failure as Error).message)).not.toContain("SECRET");
  });

  describe("a child whose grandchild keeps the pipes open", () => {
    it("returns the reply promptly after the exit, within the drain wait, instead of waiting for the pipes", async () => {
      const { result, children } = run({ stdout: '{"data":[]}', code: 0, holdStreams: true }, { deadlineMs: 5000 });
      const started = Date.now();
      expect(await result).toEqual({ code: 0, stdout: '{"data":[]}' });
      expect(Date.now() - started).toBeLessThan(DRAIN_MS + 150);
      expect(children[0]?.stdout.destroyed).toBe(true);
      expect(children[0]?.stderr.destroyed).toBe(true);
    });

    it("settles at once, without the drain wait, when stdout has already ended", async () => {
      const started = Date.now();
      await run({ stdout: "{}" }).result;
      expect(Date.now() - started).toBeLessThan(DRAIN_MS);
    });

    it("keeps the exit code of the child, also when the pipes stay open", async () => {
      expect(await run({ stdout: "{}", code: 1, holdStreams: true }).result).toEqual({ code: 1, stdout: "{}" });
    });

    it("still fails with E_TIMEOUT promptly when the child is killed and its pipes stay open", async () => {
      const { result } = run({ hang: true, holdStreams: true }, { deadlineMs: 20, graceMs: 20 });
      await expect(result).rejects.toMatchObject({ code: "E_TIMEOUT" });
    });

    it("does not let the deadline fire after the exit while it waits for the pipes", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { result, children } = run({ stdout: "{}", holdStreams: true }, { deadlineMs: 1000, graceMs: 300 });
        const settled = result.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(0);
        await until(() => children[0]?.exitCode !== undefined);
        await vi.advanceTimersByTimeAsync(DRAIN_MS);
        expect(await settled).toEqual({ code: 0, stdout: "{}" });
        expect(children[0]?.signals).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("error events", () => {
    it("survives a second error event, and any later one, without crashing, and fails once with the first", async () => {
      const { result, children } = run({ error: errnoError("ENOEXEC"), secondError: errnoError("EIO") });
      await expect(result).rejects.toMatchObject({ code: "E_SPAWN" });
      expect(() => children[0]?.emit("error", errnoError("EPIPE"))).not.toThrow();
    });

    it("survives an error event after a normal exit", async () => {
      const { result, children } = run({ stdout: "{}" });
      await result;
      expect(() => children[0]?.emit("error", errnoError("EIO"))).not.toThrow();
    });
  });

  describe("failures", () => {
    it("fails with E_TIMEOUT after SIGTERM when the child dies on it", async () => {
      const { result, children } = run({ hang: true }, { deadlineMs: 20, graceMs: 20 });
      await expect(result).rejects.toMatchObject({ code: "E_TIMEOUT", message: "the program did not answer in time" });
      expect(children[0]?.signals).toEqual(["SIGTERM"]);
    });

    it("escalates to SIGKILL after one grace period when the child ignores SIGTERM, then gives up after another", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { result, children } = run({ hang: true, ignoreTerm: true }, { deadlineMs: 1000, graceMs: 300 });
        const settled = result.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(999);
        expect(children[0]?.signals).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(children[0]?.signals).toEqual(["SIGTERM"]);
        await vi.advanceTimersByTimeAsync(299);
        expect(children[0]?.signals).toEqual(["SIGTERM"]);
        await vi.advanceTimersByTimeAsync(1);
        expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
        await vi.advanceTimersByTimeAsync(300);
        expect(await settled).toMatchObject({ code: "E_TIMEOUT" });
      } finally {
        vi.useRealTimers();
      }
    });

    it("stops the child and fails with E_PROTOCOL when stdout passes the size cap", async () => {
      const { result, children } = run({ stdout: Buffer.alloc(MAX_OUTPUT_BYTES + 1, 0x61), hang: true }, { graceMs: 20 });
      await expect(result).rejects.toMatchObject({ code: "E_PROTOCOL", message: "the program sent an unusable reply" });
      expect(children[0]?.signals).toEqual(["SIGTERM"]);
    });

    it("takes a smaller cap from `maxOutputBytes`: the child is stopped one byte over it and output of exactly the cap is kept", async () => {
      const over = run({ stdout: Buffer.alloc(101, 0x61), hang: true }, { graceMs: 20, maxOutputBytes: 100 });
      await expect(over.result).rejects.toMatchObject({ code: "E_PROTOCOL" });
      expect(over.children[0]?.signals).toEqual(["SIGTERM"]);
      expect((await run({ stdout: Buffer.alloc(100, 0x61) }, { maxOutputBytes: 100 }).result).stdout).toHaveLength(100);
    });

    it("fails with E_PROTOCOL, not with an empty reply, when stdout passes the cap after the child has exited", async () => {
      const { result, children } = run({ stdout: "{}", holdStreams: true }, { maxOutputBytes: 100 });
      const settled = result.catch((error: unknown) => error);
      await until(() => children[0]?.exitCode !== undefined);
      await new Promise<void>((resolve) => { setImmediate(resolve); }); // The exit event comes on the turn after exit().
      children[0]?.stdout.write(Buffer.alloc(101, 0x61));
      expect(await settled).toMatchObject({ code: "E_PROTOCOL" });
      expect(children[0]?.signals).toEqual([]);
    });

    describe("with a signal", () => {
      it("starts nothing when it is already aborted, and fails with E_ABORTED", async () => {
        const controller = new AbortController();
        controller.abort();
        const { result, calls, hook } = run({ stdout: "{}" }, { signal: controller.signal });
        await expect(result).rejects.toMatchObject({ code: "E_ABORTED", message: "the run was cancelled" });
        expect(calls).toEqual([]);
        expect(hook.live.size).toBe(0);
      });

      it("stops a live child on abort: SIGTERM at once, SIGKILL one grace later when it ignores SIGTERM, then E_ABORTED", async () => {
        vi.useFakeTimers();
        try {
          const controller = new AbortController();
          const { result, children } = run({ hang: true, ignoreTerm: true }, { signal: controller.signal, deadlineMs: 60_000 });
          const settled = result.catch((error: unknown) => error);
          await vi.advanceTimersByTimeAsync(10);
          expect(children[0]?.signals).toEqual([]);
          controller.abort();
          expect(children[0]?.signals).toEqual(["SIGTERM"]);
          await vi.advanceTimersByTimeAsync(GRACE_MS);
          expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
          await vi.advanceTimersByTimeAsync(GRACE_MS);
          expect(await settled).toMatchObject({ code: "E_ABORTED" });
        } finally {
          vi.useRealTimers();
        }
      });

      it("fails with E_ABORTED as soon as a child that dies on SIGTERM has gone, and releases the guard", async () => {
        const controller = new AbortController();
        const { result, children, hook } = run({ hang: true }, { signal: controller.signal, deadlineMs: 60_000 });
        expect(hook.live.size).toBe(3);
        controller.abort();
        await expect(result).rejects.toMatchObject({ code: "E_ABORTED" });
        expect(children[0]?.signals).toEqual(["SIGTERM"]);
        expect(hook.live.size).toBe(0);
      });

      it("ignores an abort that comes after the run has ended, and takes its listener off the signal", async () => {
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, "removeEventListener");
        const { result, children } = run({ stdout: "{}" }, { signal: controller.signal });
        expect(await result).toEqual({ code: 0, stdout: "{}" });
        expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
        controller.abort();
        expect(children[0]?.signals).toEqual([]);
      });
    });

    it("accepts output of exactly the cap", async () => {
      const { stdout } = await run({ stdout: Buffer.alloc(MAX_OUTPUT_BYTES, 0x61) }).result;
      expect(stdout).toHaveLength(MAX_OUTPUT_BYTES);
    });

    it.each([
      ["a spawn that throws ENOENT", { throws: errnoError("ENOENT") }],
      ["an asynchronous ENOENT error", { error: errnoError("ENOENT") }],
    ] as [string, Reply][])("fails with E_NOT_FOUND for %s", async (_name, reply) => {
      await expect(run(reply).result).rejects.toMatchObject({ code: "E_NOT_FOUND" });
    });

    it.each([
      ["ENOEXEC thrown", { throws: errnoError("ENOEXEC") }],
      ["an asynchronous ENOEXEC error (the placeholder script of an install without its postinstall)", { error: errnoError("ENOEXEC") }],
      ["an asynchronous EACCES error", { error: errnoError("EACCES") }],
    ] as [string, Reply][])("fails with E_SPAWN for %s, without the path", async (_name, reply) => {
      const failure = await run(reply).result.catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: "E_SPAWN", message: "the program could not be started" });
      expect((failure as Error).message).not.toContain(COMMAND);
    });
  });

  describe("the guard", () => {
    it("registers exit, SIGHUP, and SIGTERM handlers while the child runs and removes them all when it exits", async () => {
      const { result, hook, children } = run({ hang: true });
      expect([...hook.live.keys()].sort()).toEqual(["SIGHUP", "SIGTERM", "exit"]);
      children[0]?.exit(0);
      await result;
      expect(hook.live.size).toBe(0);
    });

    it("removes them when the run fails too", async () => {
      const { result, hook } = run({ hang: true }, { deadlineMs: 10, graceMs: 5 });
      await result.catch(() => undefined);
      expect(hook.live.size).toBe(0);
    });

    it("kills the child with SIGKILL when the exit handler runs", () => {
      const { hook, children } = run({ hang: true });
      hook.live.get("exit")?.();
      expect(children[0]?.signals).toEqual(["SIGKILL"]);
    });
  });
});

describe("timing", () => {
  it("keeps the two graces at 300 ms and the drain wait at 200 ms", () => {
    expect(GRACE_MS).toBe(300);
    expect(DRAIN_MS).toBe(200);
  });
});
