import { describe, expect, it } from "vitest";
import { catalogEntrySchema } from "../../catalog/catalog.js";
import { FakeChild, fakeSpawn, scriptedServer } from "../../../test/fake-codex.js";
import type { Message } from "../../../test/fake-codex.js";
import { ProviderUnavailableError } from "../types.js";
import { JARBAS_VERSION } from "../../version.js";
import { createCodexLister, mapCodexThread } from "./lister.js";

const SENTINEL = "SENTINEL fix my secret login flow";
const CREATED = 1_763_000_000; // seconds
const UPDATED = 1_763_086_400;
const FAST = { deadlineMs: 1000, graceMs: 20 };
const CODEX = "/opt/jarbas-test/bin/codex";
/** A PATH lookup that finds codex at the absolute path CODEX. */
const FOUND = { env: { PATH: "/opt/jarbas-test/bin" }, isExecutable: async (file: string) => file === CODEX };

function uuid(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function thread(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: uuid(1), cwd: "/work/app", createdAt: CREATED, updatedAt: UPDATED, name: "Fix login", preview: "Please fix the login", gitInfo: { branch: "main" }, source: "cli", parentThreadId: null, ephemeral: false, ...overrides };
}

interface Server { child: FakeChild; requests: Message[] }

/** Serves `active` then (for archived requests) `archived`, in pages of `size`. */
function serve(active: unknown[], archived: unknown[] = [], size = 100): Server {
  const requests: Message[] = [];
  const child = scriptedServer((params) => {
    requests.push(params);
    const source = params.archived === true ? archived : active;
    const start = typeof params.cursor === "string" ? Number(params.cursor) : 0;
    const next = start + size;
    return { data: source.slice(start, next), nextCursor: next < source.length ? String(next) : null, backwardsCursor: "ignored" };
  });
  return { child, requests };
}

function lister(child: FakeChild) {
  const { spawnProcess, calls } = fakeSpawn(child);
  return { lister: createCodexLister({ ...FAST, spawnProcess, cli: FOUND }), calls };
}

async function listAll(active: unknown[], archived: unknown[] = []) {
  const server = serve(active, archived);
  const { lister: subject } = lister(server.child);
  return { result: await subject.list(), ...server };
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  return promise.then(() => new Error("did not fail"), (error: unknown) => error as Error);
}

describe("createCodexLister protocol", () => {
  it("does the handshake, then lists with the required parameters, then archived with archived: true", async () => {
    const { child, requests } = await listAll([thread()]);
    expect(child.received.map((message) => message.method)).toEqual(["initialize", "initialized", "thread/list", "thread/list"]);
    expect(child.received[0]).toEqual({ id: 1, method: "initialize", params: { clientInfo: { name: "jarbas", version: JARBAS_VERSION } } });
    expect(requests).toEqual([
      { limit: 100, useStateDbOnly: true, modelProviders: [], sortKey: "recency_at" },
      { limit: 100, useStateDbOnly: true, modelProviders: [], sortKey: "recency_at", archived: true },
    ]);
  });

  it("sends the same filters and sort key on every page, and the cursor unchanged, in both passes", async () => {
    const many = Array.from({ length: 250 }, (_, index) => thread({ id: uuid(index + 1) }));
    const { requests } = await listAll(many, many.slice(0, 120));
    expect(requests).toHaveLength(5);
    for (const params of requests) {
      expect(params).toMatchObject({ limit: 100, useStateDbOnly: true, modelProviders: [], sortKey: "recency_at" });
    }
    expect(requests.map((params) => params.cursor)).toEqual([undefined, "100", "200", undefined, "100"]);
    expect(requests.map((params) => params.archived)).toEqual([undefined, undefined, undefined, true, true]);
  });

  it("uses one process, and closes it after the last response", async () => {
    const server = serve([thread()]);
    const { lister: subject, calls } = lister(server.child);
    await subject.list();
    expect(calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
    expect(server.child.stdin.writableEnded).toBe(true);
    expect(server.child.exitCode).toBe(0);
    expect(server.child.signals).toEqual([]);
  });

  it("follows nextCursor across several 100-item pages", async () => {
    const threads = Array.from({ length: 250 }, (_, index) => thread({ id: uuid(index + 1), name: `Title ${index}` }));
    const { result, requests } = await listAll(threads);
    expect(result.sessions).toHaveLength(250);
    expect(result.skipped).toBe(0);
    const main = requests.filter((params) => params.archived !== true);
    expect(main.map((params) => params.cursor)).toEqual([undefined, "100", "200"]);
    expect(main.every((params) => params.limit === 100)).toBe(true);
  });

  it("de-duplicates by id across pages", async () => {
    const first = Array.from({ length: 100 }, (_, index) => thread({ id: uuid(index + 1) }));
    const second = [thread({ id: uuid(100) }), thread({ id: uuid(101) })];
    const { result } = await listAll([...first, ...second]);
    expect(result.sessions.map((session) => session.nativeSessionId)).toHaveLength(101);
    expect(new Set(result.sessions.map((session) => session.nativeSessionId)).size).toBe(101);
  });

  it("counts a repeated skipped thread once", async () => {
    const { result } = await listAll([thread({ source: "exec" }), thread({ source: "exec" })]);
    expect(result.skipped).toBe(1);
    expect(result.skippedIds).toEqual([uuid(1)]);
  });

  it("stops after 50 pages and returns what it read, marked incomplete", async () => {
    const requests: Message[] = [];
    const child = scriptedServer((params) => {
      requests.push(params);
      return { data: [thread({ id: uuid(requests.length) })], nextCursor: `cursor-${requests.length}` };
    });
    const result = await lister(child).lister.list();
    expect(result.complete).toBe(false);
    expect(result.sessions).toHaveLength(50); // One thread per active page.
    expect(result.skippedIds).toHaveLength(50); // One per archived page.
    expect(requests).toHaveLength(100); // 50 pages per pass, then it stops.
    expect(child.exitCode).toBe(0);
  });

  it("stops at once, incomplete, when the cursor equals the previous cursor", async () => {
    const requests: Message[] = [];
    const child = scriptedServer((params) => { requests.push(params); return { data: [thread()], nextCursor: "same" }; });
    const result = await lister(child).lister.list();
    expect(result.complete).toBe(false);
    expect(result.sessions).toHaveLength(1);
    expect(requests.filter((params) => params.archived !== true).map((params) => params.cursor)).toEqual([undefined, "same"]);
    expect(requests).toHaveLength(4); // Two requests per pass, then it stops.
  });

  it("stops, incomplete, when a cursor comes back after another one", async () => {
    const cursors = ["a", "b", "a"];
    const requests: Message[] = [];
    const child = scriptedServer((params) => { requests.push(params); return { data: [], nextCursor: cursors[requests.filter((item) => item.archived !== true).length - 1] ?? null }; });
    expect((await lister(child).lister.list()).complete).toBe(false);
  });

  it("leaves complete absent for a listing that ended normally", async () => {
    const { result } = await listAll([thread()]);
    expect(result).not.toHaveProperty("complete");
  });

  it("is incomplete when only the archived pass was cut short, and still returns the active sessions", async () => {
    const child = scriptedServer((params) => (params.archived === true ? { data: [], nextCursor: "same" } : { data: [thread()], nextCursor: null }));
    const result = await lister(child).lister.list();
    expect(result.complete).toBe(false);
    expect(result.sessions).toHaveLength(1);
  });

  it("ignores items past 100 on one page, so a broken server cannot grow the result without bound", async () => {
    const many = Array.from({ length: 5000 }, (_, index) => thread({ id: uuid(index + 1) }));
    const child = scriptedServer((params) => (params.archived === true ? { data: [], nextCursor: null } : { data: many, nextCursor: null }));
    const result = await lister(child).lister.list();
    expect(result.sessions).toHaveLength(100);
    expect(result.sessions[99]?.nativeSessionId).toBe(uuid(100));
    expect(result).not.toHaveProperty("complete");
  });

  it.each([
    ["data is not a list", { data: "nope", nextCursor: null }],
    ["nextCursor has the wrong type", { data: [], nextCursor: 5 }],
    ["there is no data", { nextCursor: null }],
    ["the result is not an object", "text"],
  ])("fails with a fixed protocol error when %s", async (_name, page) => {
    const child = scriptedServer(() => page as Message);
    const error = await failure(lister(child).lister.list());
    expect(error).toMatchObject({ code: "E_PROTOCOL", message: "codex app-server sent an unusable reply" });
    expect(child.stdin.writableEnded).toBe(true);
  });

  it("accepts a missing nextCursor as the last page, and ignores unknown keys", async () => {
    const child = scriptedServer(() => ({ data: [{ ...thread(), path: "/home/x/.codex/sessions/a.jsonl", futureField: { a: 1 } }], extra: true }));
    expect((await lister(child).lister.list()).sessions).toHaveLength(1);
  });

  it("ignores notifications and answers a server request while listing", async () => {
    const child = scriptedServer(() => ({ data: [thread()], nextCursor: null }));
    const original = child.onMessage;
    child.onMessage = (message, self) => {
      if (message.method === "thread/list") {
        self.send({ method: "thread/updated", params: { preview: SENTINEL } });
        self.send({ id: "s1", method: "account/chatgptAuthTokens/refresh", params: {} });
        self.sendRaw(`log line with ${SENTINEL}\n`);
      }
      original(message, self);
    };
    const result = await lister(child).lister.list();
    expect(result.sessions).toHaveLength(1);
    const replies = child.received.filter((message) => message.id === "s1");
    expect(replies).toHaveLength(2); // One per pass.
    for (const reply of replies) expect(reply).toEqual({ id: "s1", error: { code: -32601, message: expect.any(String) } });
  });
});

describe("mapping", () => {
  it("maps id, cwd, title, branch, and seconds to ISO strings", async () => {
    const { result } = await listAll([thread()]);
    expect(result).toEqual({
      sessions: [{
        provider: "codex", nativeSessionId: uuid(1), projectPath: "/work/app", nativeTitle: "Fix login",
        nativeCreatedAt: new Date(CREATED * 1000).toISOString(), nativeUpdatedAt: new Date(UPDATED * 1000).toISOString(), gitBranch: "main",
      }],
      skipped: 0, skippedIds: [],
    });
    expect(result.sessions[0]?.nativeCreatedAt).toBe("2025-11-13T02:13:20.000Z");
  });

  it("accepts the vscode source, and cleans the title and branch", () => {
    const mapped = mapCodexThread(thread({ source: "vscode", name: "  Fix\u001b[31m  login\u0007 ", gitInfo: { branch: " feat/\u200blogin " } }) as never);
    expect(mapped).toMatchObject({ nativeTitle: "Fix login", gitBranch: "feat/login" });
  });

  it("omits the title when name is null, empty, or only invisible text, and the branch when absent", () => {
    for (const name of [null, undefined, "", " \u200b\u0007 "]) expect(mapCodexThread(thread({ name }) as never)?.nativeTitle).toBeUndefined();
    for (const gitInfo of [null, undefined, {}, { branch: null }]) expect(mapCodexThread(thread({ gitInfo }) as never)?.gitBranch).toBeUndefined();
  });

  it("drops a title that echoes the preview: equal, either prefix, any case, trailing ellipsis", () => {
    const preview = "Fix the login bug in the callback";
    for (const name of [preview, "FIX the login bug in the callback", "Fix the login...", `${preview} and then add tests`, "Fix the login\u2026"]) {
      expect(mapCodexThread(thread({ name, preview }) as never)?.nativeTitle).toBeUndefined();
    }
    expect(mapCodexThread(thread({ name: "Auth refactor", preview }) as never)?.nativeTitle).toBe("Auth refactor");
    expect(mapCodexThread(thread({ name: "Auth refactor", preview: null }) as never)?.nativeTitle).toBe("Auth refactor");
  });

  it("produces fields the catalog schema accepts, even for a long emoji title", () => {
    const mapped = mapCodexThread(thread({ name: "\u{1F600}".repeat(150), gitInfo: { branch: "\u{1F600}".repeat(150) } }) as never);
    const entry = catalogEntrySchema.safeParse({
      id: uuid(9), provider: "codex", nativeSessionId: mapped?.nativeSessionId, projectPath: mapped?.projectPath, source: "discovered",
      native: { title: mapped?.nativeTitle, createdAt: mapped?.nativeCreatedAt, updatedAt: mapped?.nativeUpdatedAt, gitBranch: mapped?.gitBranch },
      missing: false, createdAt: mapped?.nativeUpdatedAt, updatedAt: mapped?.nativeUpdatedAt, archived: false,
    });
    expect(entry.success).toBe(true);
  });
});

describe("skip rules", () => {
  const skipped: [string, Record<string, unknown>][] = [
    ["source exec", { source: "exec" }],
    ["source mcp", { source: "mcp" }],
    ["an object source", { source: { subagent: "review" } }],
    ["no source", { source: undefined }],
    ["a parent thread", { parentThreadId: uuid(2) }],
    ["an ephemeral thread", { ephemeral: true }],
    ["no cwd", { cwd: undefined }],
    ["a null cwd", { cwd: null }],
    ["a relative cwd", { cwd: "work/app" }],
    ["a cwd with a control character", { cwd: "/work/\u001b[31mapp" }],
    ["a time that is not a number", { updatedAt: "1763086400" }],
    ["an out-of-range time", { updatedAt: 1e20 }],
  ];

  it.each(skipped)("skips and counts a thread with %s, and keeps its valid id in skippedIds", async (_name, overrides) => {
    const { result } = await listAll([thread(overrides), thread({ id: uuid(2) })]);
    expect(result.sessions.map((session) => session.nativeSessionId)).toEqual([uuid(2)]);
    expect(result.skipped).toBe(1);
    expect(result.skippedIds).toEqual([uuid(1)]);
  });

  it.each([["a leading dash", "-resume"], ["padding", " padded "], ["a newline", "bad\nid"], ["a bidi control", "bad\u202eid"], ["an empty id", ""], ["a very long id", "x".repeat(513)]])(
    "skips and counts a thread whose id has %s, without listing the id",
    async (_name, id) => {
      const { result } = await listAll([thread({ id }), thread({ id: uuid(2) })]);
      expect(result.sessions).toHaveLength(1);
      expect(result.skipped).toBe(1);
      expect(result.skippedIds).toEqual([]);
    },
  );

  it("skips and counts items that are not objects, or have no id, without failing the listing", async () => {
    const { result } = await listAll([42, null, "text", [1], { source: "cli" }, thread()]);
    expect(result.sessions).toHaveLength(1);
    expect(result.skipped).toBe(5);
    expect(result.skippedIds).toEqual([]);
  });

  it.each([["missing", undefined], ["not a number", "1763000000"], ["out of range", -1e20], ["null", null]])(
    "imports a thread whose creation time is %s, without a creation time",
    async (_name, createdAt) => {
      const { result } = await listAll([thread({ createdAt })]);
      expect(result.skipped).toBe(0);
      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0]?.nativeCreatedAt).toBeUndefined();
      expect(result.sessions[0]?.nativeUpdatedAt).toBe(new Date(UPDATED * 1000).toISOString());
    },
  );

  it("imports a thread that omits parentThreadId, ephemeral, name, preview, and gitInfo entirely", async () => {
    const { id, cwd, createdAt, updatedAt, source } = thread();
    const { result } = await listAll([{ id, cwd, createdAt, updatedAt, source }]);
    expect(result.sessions).toHaveLength(1);
    expect(result.skipped).toBe(0);
  });

  it("keeps a thread whose optional fields have the wrong type", async () => {
    const { result } = await listAll([thread({ name: 5, preview: {}, gitInfo: "main" })]);
    expect(result.sessions[0]).toMatchObject({ nativeSessionId: uuid(1) });
    expect(result.sessions[0]?.nativeTitle).toBeUndefined();
    expect(result.sessions[0]?.gitBranch).toBeUndefined();
  });
});

describe("archived threads", () => {
  it("are not imported, and their valid ids go to skippedIds without counting as skipped", async () => {
    const { result } = await listAll([thread()], [thread({ id: uuid(5) }), thread({ id: uuid(6), source: "exec" }), thread({ id: "-bad" }), 7]);
    expect(result.sessions.map((session) => session.nativeSessionId)).toEqual([uuid(1)]);
    expect(result.skipped).toBe(0);
    expect(result.skippedIds).toEqual([uuid(5), uuid(6)]);
  });

  it("are paginated too", async () => {
    const archived = Array.from({ length: 230 }, (_, index) => thread({ id: uuid(index + 1000) }));
    const { result, requests } = await listAll([], archived);
    expect(result.sessions).toEqual([]);
    expect(result.skippedIds).toHaveLength(230);
    expect(requests.filter((params) => params.archived === true).map((params) => params.cursor)).toEqual([undefined, "100", "200"]);
  });
});

describe("privacy", () => {
  const leaky = thread({
    name: "Auth refactor", preview: SENTINEL, path: `/home/x/.codex/${SENTINEL}.jsonl`,
    gitInfo: { branch: "main", originUrl: `https://example.com/${SENTINEL}.git`, sha: SENTINEL },
    cliVersion: SENTINEL, agentNickname: SENTINEL,
  });

  it("never returns the preview, path, origin URL, sha, or any other unused field", async () => {
    const { result } = await listAll([leaky, thread({ id: uuid(2), name: SENTINEL, preview: SENTINEL })], [{ ...leaky, id: uuid(3) }]);
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
    expect(result.sessions).toHaveLength(2);
    expect(result.sessions[1]?.nativeTitle).toBeUndefined();
    const defined = (session: object): string[] => Object.entries(session).filter(([, value]) => value !== undefined).map(([key]) => key).sort();
    expect(defined(result.sessions[0] ?? {})).toEqual(["gitBranch", "nativeCreatedAt", "nativeSessionId", "nativeTitle", "nativeUpdatedAt", "projectPath", "provider"]);
  });

  it("never puts a server error message into a thrown error", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => self.send({ id: message.id, error: { code: -32000, message: SENTINEL, data: { preview: SENTINEL } } });
    const error = await failure(lister(child).lister.list());
    expect(error).toMatchObject({ code: "E_SERVER_ERROR" });
    expect(`${error.name} ${error.message} ${String(error.stack)} ${JSON.stringify(error)}`).not.toContain(SENTINEL);
    expect(error.cause).toBeUndefined();
  });

  it("never exposes stderr, even when the child fails", async () => {
    const child = new FakeChild();
    child.onMessage = (_message, self) => { self.stderr.write(`panic: ${SENTINEL}\n`); self.exit(2); };
    const error = await failure(lister(child).lister.list());
    expect(error).toMatchObject({ code: "E_EXIT" });
    expect(`${error.message} ${String(error.stack)} ${JSON.stringify(error)}`).not.toContain(SENTINEL);
  });

  it("never exposes a non-JSON line", async () => {
    const child = new FakeChild();
    child.onMessage = (message, self) => { self.sendRaw(`${SENTINEL}\n`); self.send({ id: message.id, result: { data: [], nextCursor: null } }); };
    const result = await lister(child).lister.list();
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
  });
});

describe("failures", () => {
  it("surfaces a missing codex as ProviderUnavailableError", async () => {
    const spawnProcess = () => { throw Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" }); };
    const error = await failure(createCodexLister({ ...FAST, spawnProcess, cli: FOUND }).list());
    expect(error).toBeInstanceOf(ProviderUnavailableError);
  });

  it("surfaces an ENOENT error event as ProviderUnavailableError and leaves no child running", async () => {
    const child = new FakeChild();
    child.onMessage = () => { child.emit("error", Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" })); };
    expect(await failure(lister(child).lister.list())).toBeInstanceOf(ProviderUnavailableError);
    expect(child.signals).toEqual([]);
  });

  it("times out with a fixed error and stops the child that never answers", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    const { spawnProcess } = fakeSpawn(child);
    const error = await failure(createCodexLister({ deadlineMs: 30, graceMs: 20, spawnProcess, cli: FOUND }).list());
    expect(error).toMatchObject({ code: "E_TIMEOUT" });
    expect(child.signals).toEqual(["SIGTERM"]); // No polite wait for stdin after a deadline.
    expect(child.exitCode).not.toBeNull();
  });

  it("closes the child when the server dies during the archived pass", async () => {
    const child = new FakeChild();
    let lists = 0;
    child.onMessage = (message, self) => {
      if (message.method === "initialize") self.send({ id: message.id, result: {} });
      if (message.method === "thread/list") {
        lists += 1;
        if (lists === 1) self.send({ id: message.id, result: { data: [thread()], nextCursor: null } });
        else self.exit(1);
      }
    };
    expect(await failure(lister(child).lister.list())).toMatchObject({ code: "E_EXIT" });
    expect(child.exitCode).not.toBeNull();
    expect(child.signals).toEqual([]);
  });
});

describe("detect and spawn agree", () => {
  it("needs the CLI, and looks for codex on the injected PATH, returning the absolute path", async () => {
    const found = createCodexLister({ cli: { env: { PATH: "/a:/b" }, isExecutable: async (file) => file === "/b/codex" } });
    expect(found.provider).toBe("codex");
    expect(found.needsCli).toBe(true);
    expect(await found.detect()).toEqual({ cli: "found", path: "/b/codex" });
    expect(await createCodexLister({ cli: { env: { PATH: "" }, isExecutable: async () => true } }).detect()).toEqual({ cli: "not-found" });
  });

  it("spawns exactly the detected absolute path with the fixed arguments, never the bare name", async () => {
    const child = scriptedServer(() => ({ data: [], nextCursor: null }));
    const { spawnProcess, calls } = fakeSpawn(child);
    const subject = createCodexLister({ ...FAST, spawnProcess, cli: { env: { PATH: "/first:/second" }, isExecutable: async (file) => file === "/second/codex" } });
    const detected = await subject.detect();
    await subject.list();
    expect(calls).toEqual([{ command: detected.path, args: ["app-server", "-c", "features.plugins=false"] }]);
    expect(calls[0]?.command).toBe("/second/codex");
  });

  it("does not spawn, and is unavailable, when detection finds nothing", async () => {
    const { spawnProcess, calls } = fakeSpawn(new FakeChild());
    const error = await failure(createCodexLister({ ...FAST, spawnProcess, cli: { env: { PATH: "relative:." }, isExecutable: async () => true } }).list());
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(calls).toEqual([]);
  });

  it("does not spawn anything to detect", async () => {
    const { spawnProcess, calls } = fakeSpawn();
    await createCodexLister({ spawnProcess, cli: { env: { PATH: "/a" }, isExecutable: async () => true } }).detect();
    expect(calls).toEqual([]);
  });
});
