import { afterEach, describe, expect, it, vi } from "vitest";
import { V1, V2, errnoError, isVersion, pageJson, scriptedOpencode, sessionJson } from "../../../test/fake-opencode.js";
import type { Reply } from "../../../test/fake-opencode.js";
import { ProviderUnavailableError, ProviderUnsupportedError } from "../types.js";
import type { SessionLister } from "../types.js";
import { createOpencodeLister, mapOpencodeSession, pageArgs } from "./lister.js";
import type { OpencodeListerDeps } from "./lister.js";
import { MAX_OUTPUT_BYTES } from "./run.js";

const PATH = "/opt/mirante-test/bin";
const COMMAND = `${PATH}/opencode`;
const CLI = { env: { PATH }, isExecutable: async (file: string) => file === COMMAND };
const FIRST = ["api", "session.list", "--param", "parentID=null", "--param", "order=asc", "--param", "limit=1000", "--standalone"];
const next = (cursor: string): string[] => ["api", "session.list", "--param", `cursor=${cursor}`, "--param", "limit=1000", "--standalone"];

const sessions = (from: number, count: number): unknown[] => Array.from({ length: count }, (_, index) => sessionJson(`ses_${String(from + index).padStart(6, "0")}`));

/** A lister over a scripted opencode. `pages` answers each `api session.list` call, by call number from 0. */
function setup(pages: (args: string[], page: number) => Reply, deps: OpencodeListerDeps = {}, version: Reply = { stdout: V2 }) {
  let page = 0;
  const fake = scriptedOpencode((args) => (isVersion(args) ? version : pages(args, page++)));
  const lister: SessionLister = createOpencodeLister({ cli: CLI, spawnProcess: fake.spawnProcess, graceMs: 5, ...deps });
  return { ...fake, lister };
}

afterEach(() => { vi.useRealTimers(); });

/** Waits on the real event loop (only setTimeout is faked) until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 1000 && !done(); turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
  expect(done()).toBe(true);
}

describe("the OpenCode lister", () => {
  it("is the opencode provider, needs its program, and detects it on PATH without spawning", async () => {
    const { lister, calls } = setup(() => ({ stdout: pageJson([]) }));
    expect(lister.provider).toBe("opencode");
    expect(lister.needsCli).toBe(true);
    expect(await lister.detect()).toEqual({ cli: "found", path: COMMAND });
    expect(calls).toEqual([]);
  });

  it("reports a missing program as not installed and starts nothing", async () => {
    const fake = scriptedOpencode(() => ({}));
    const lister = createOpencodeLister({ cli: { env: { PATH }, isExecutable: async () => false }, spawnProcess: fake.spawnProcess });
    expect(await lister.detect()).toEqual({ cli: "not-found" });
    await expect(lister.list()).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(lister.exists?.("ses_x", "/work")).rejects.toThrow(); // Unknown, never a refusal.
    await expect(lister.exists?.("ses_x", "/work")).rejects.not.toBeInstanceOf(ProviderUnsupportedError);
    expect(fake.calls).toEqual([]);
  });

  it("treats a program that goes missing between detection and start as not installed", async () => {
    const { lister } = setup(() => ({}), {}, { throws: errnoError("ENOENT") });
    await expect(lister.list()).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  describe("the version gate", () => {
    it("lets version 2 through, after exactly one --version call on the detected path", async () => {
      const { lister, calls } = setup(() => ({ stdout: pageJson([]) }));
      await lister.list();
      expect(calls[0]).toEqual({ command: COMMAND, args: ["--version"] });
      expect(calls[1]).toEqual({ command: COMMAND, args: FIRST });
    });

    it.each([
      ["a bare 1.19.6", { stdout: V1 }],
      ["opencode v1.9.0", { stdout: "opencode v1.9.0\n" }],
    ] as [string, Reply][])("answers %s with the fixed upgrade notice and never sends api", async (_name, version) => {
      const { lister, calls } = setup(() => ({ stdout: pageJson([sessionJson("ses_1")]) }), {}, version);
      const failure = await lister.list().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ProviderUnsupportedError);
      expect((failure as Error).message).toBe("OpenCode 2.0 or newer is needed");
      expect(calls).toEqual([{ command: COMMAND, args: ["--version"] }]);
    });

    it.each([
      ["empty output", { stdout: "" }],
      ["an exit code of 1", { stdout: V2, code: 1 }],
      ["the placeholder text", { stdout: "postinstall script was not run", code: 1 }],
      ["a program that cannot run (ENOEXEC)", { error: errnoError("ENOEXEC") }],
    ] as [string, Reply][])("fails with a fixed error for %s and never sends api", async (_name, version) => {
      const { lister, calls } = setup(() => ({ stdout: pageJson([]) }), {}, version);
      const failure = await lister.list().catch((error: unknown) => error);
      expect(failure).toMatchObject({ name: "OpencodeError" });
      expect(failure).not.toBeInstanceOf(ProviderUnsupportedError);
      expect(calls.every((call) => !call.args.includes("api"))).toBe(true);
    });

    it("fails with E_TIMEOUT when the version check hangs", async () => {
      const { lister, calls } = setup(() => ({}), { deadlineMs: 30 }, { hang: true });
      await expect(lister.list()).rejects.toMatchObject({ code: "E_TIMEOUT" });
      expect(calls).toHaveLength(1);
    });
  });

  describe("the arguments", () => {
    it("sends the exact first-page array, with --standalone, and walks pages oldest update first", async () => {
      const { lister, calls } = setup(() => ({ stdout: pageJson([]) }));
      await lister.list();
      expect(calls[1]?.args).toEqual(FIRST);
      expect(pageArgs(undefined)).toEqual(FIRST);
    });

    it("sends the cursor with the limit again, and --standalone, on the next page", async () => {
      const { lister, calls } = setup((_args, page) => ({ stdout: page === 0 ? pageJson(sessions(0, 1000), "abc_DEF-123") : pageJson(sessions(1000, 3), "zzz") }));
      const result = await lister.list();
      expect(calls.map((call) => call.args)).toEqual([["--version"], FIRST, next("abc_DEF-123")]);
      expect(result.sessions).toHaveLength(1003);
      expect(result.complete).toBeUndefined();
    });

    it("never uses a shell, a bare name, or the current directory: every call is the detected absolute path", async () => {
      const { lister, calls } = setup(() => ({ stdout: pageJson([]) }));
      await lister.list();
      expect(calls.every((call) => call.command === COMMAND)).toBe(true);
    });
  });

  describe("paging", () => {
    it("ends the walk on a page shorter than the page size, even with a cursor", async () => {
      const { lister, calls } = setup(() => ({ stdout: pageJson(sessions(0, 999), "more") }));
      const result = await lister.list();
      expect(result.sessions).toHaveLength(999);
      expect(result.complete).toBeUndefined();
      expect(calls).toHaveLength(2);
    });

    it("ends the walk when the cursor is null, also on a full page", async () => {
      const { lister, calls } = setup(() => ({ stdout: pageJson(sessions(0, 1000), null) }));
      expect((await lister.list()).complete).toBeUndefined();
      expect(calls).toHaveLength(2);
    });

    it("ends the walk when the cursor is missing", async () => {
      const { lister } = setup(() => ({ stdout: JSON.stringify({ data: sessions(0, 1000) }) }));
      expect((await lister.list()).complete).toBeUndefined();
    });

    it("returns what it read, marked incomplete, when a cursor repeats", async () => {
      const { lister, calls } = setup((_args, page) => ({ stdout: pageJson(sessions(page * 1000, 1000), "same") }));
      const result = await lister.list();
      expect(result.complete).toBe(false);
      expect(result.sessions).toHaveLength(2000);
      expect(calls).toHaveLength(3);
    });

    it("stops at 10 pages, marked incomplete", async () => {
      const { lister, calls } = setup((_args, page) => ({ stdout: pageJson(sessions(page * 1000, 1000), `cursor${String(page)}`) }));
      const result = await lister.list();
      expect(result.complete).toBe(false);
      expect(result.sessions).toHaveLength(10_000);
      expect(calls).toHaveLength(11); // The version check and 10 pages.
    });

    it("drops repeated IDs", async () => {
      const { lister } = setup((_args, page) => ({ stdout: page === 0 ? pageJson([...sessions(0, 998), sessionJson("ses_000000"), sessionJson("ses_dup")], "n") : pageJson([sessionJson("ses_dup")]) }));
      const result = await lister.list();
      expect(result.sessions.map((session) => session.nativeSessionId)).toEqual([...sessions(0, 998), sessionJson("ses_dup")].map((item) => (item as { id: string }).id));
    });

    it.each([1001, 1500])("fails with E_PROTOCOL for a page of %i items, which is longer than the limit it was asked for, so nothing is cut and nothing is marked missing", async (count) => {
      const { lister, calls } = setup(() => ({ stdout: pageJson(sessions(0, count), "abc") }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_PROTOCOL", message: "opencode sent an unusable reply" });
      expect(calls).toHaveLength(2); // The version check and the page: no next page after a cut.
    });

    it("accepts a page of exactly the limit", async () => {
      const { lister } = setup(() => ({ stdout: pageJson(sessions(0, 1000), null) }));
      expect((await lister.list()).sessions).toHaveLength(1000);
    });

    it.each([
      ["a character outside the alphabet", "abc=="],
      ["a space", "abc def"],
      ["a slash", "abc/def"],
      ["an empty string", ""],
      ["one that is too long", "a".repeat(4097)],
    ])("fails with E_PROTOCOL for a cursor with %s, and never sends it", async (_name, cursor) => {
      const { lister, calls } = setup(() => ({ stdout: pageJson(sessions(0, 1000), cursor) }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_PROTOCOL" });
      expect(calls).toHaveLength(2);
    });

    it("fails with E_PROTOCOL for a cursor of the wrong type", async () => {
      const { lister } = setup(() => ({ stdout: JSON.stringify({ data: sessions(0, 1000), cursor: { next: 5 } }) }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_PROTOCOL" });
    });

    it("accepts a cursor of exactly 4096 allowed characters", async () => {
      const cursor = "a".repeat(4096);
      const { lister, calls } = setup((_args, page) => ({ stdout: page === 0 ? pageJson(sessions(0, 1000), cursor) : pageJson([]) }));
      await lister.list();
      expect(calls[2]?.args).toEqual(next(cursor));
    });
  });

  describe("time", () => {
    it("returns the sessions read so far, incomplete, when a later page times out", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { lister, children } = setup((_args, page) => (page === 0 ? { stdout: pageJson(sessions(0, 1000), "n1") } : { hang: true }), { now: () => 0 });
      const pending = lister.list();
      await until(() => children.length === 3); // The version check and the first page are done, the second page hangs.
      await vi.advanceTimersByTimeAsync(3100);
      const result = await pending;
      expect(result.complete).toBe(false);
      expect(result.sessions).toHaveLength(1000);
      expect(children[2]?.signals).toEqual(["SIGTERM"]);
    });

    it("fails with E_TIMEOUT when the first page times out", async () => {
      const { lister, children } = setup(() => ({ hang: true }), { deadlineMs: 40 });
      await expect(lister.list()).rejects.toMatchObject({ code: "E_TIMEOUT", message: "opencode did not answer in time" });
      expect(children[1]?.signals).toEqual(["SIGTERM"]);
    });

    it("fails with E_TIMEOUT and starts no first page when the version check used the whole deadline", async () => {
      let reads = 0;
      // Reads of the clock: the start, the time left for the version check, then the time left for the first page.
      const { lister, calls } = setup(() => ({ stdout: pageJson([]) }), { now: () => (reads += 1) <= 2 ? 0 : 3000 });
      await expect(lister.list()).rejects.toMatchObject({ code: "E_TIMEOUT" });
      expect(calls).toEqual([expect.objectContaining({ args: ["--version"] })]);
    });

    it("starts no new page with less than 600 ms of the deadline left, and says it is incomplete", async () => {
      let clock = 0;
      const { lister, calls } = setup(() => { clock = 2500; return { stdout: pageJson(sessions(0, 1000), "n1") }; }, { now: () => clock });
      const result = await lister.list();
      expect(result.complete).toBe(false);
      expect(result.sessions).toHaveLength(1000);
      expect(calls).toHaveLength(2);
    });
  });

  describe("errors", () => {
    it("fails with the fixed E_EXIT text for exit 1 and never parses or quotes the body or stderr", async () => {
      const PROMPT = "please summarise my secret plan for /Users/someone/work";
      const { lister } = setup(() => ({ stdout: JSON.stringify({ _tag: "Boom", message: PROMPT, data: [sessionJson("ses_1")] }), stderr: `HTTP 500 ${PROMPT}`, code: 1 }));
      const failure = await lister.list().catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: "E_EXIT", message: "opencode exited with an error" });
      expect(JSON.stringify(failure)).not.toContain("secret");
      expect(String((failure as Error).stack)).not.toContain("secret");
    });

    it.each([
      ["malformed JSON", "{not json"],
      ["an empty reply", ""],
      ["a JSON value that is not an object", "[]"],
      ["an envelope with no data", JSON.stringify({ cursor: { next: null } })],
      ["data that is not an array", JSON.stringify({ data: {} })],
      ["a reply followed by other text", `${pageJson([])}\nextra`],
    ])("fails with the fixed E_PROTOCOL text for %s", async (_name, stdout) => {
      const { lister } = setup(() => ({ stdout }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_PROTOCOL", message: "opencode sent an unusable reply" });
    });

    it("fails with E_PROTOCOL, and stops the child, when stdout is oversized", async () => {
      const { lister, children } = setup(() => ({ stdout: Buffer.alloc(MAX_OUTPUT_BYTES + 1, 0x20), hang: true }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_PROTOCOL" });
      expect(children[1]?.signals).toEqual(["SIGTERM"]);
    });

    it("fails with E_SPAWN when the first page cannot run", async () => {
      const { lister } = setup(() => ({ error: errnoError("ENOEXEC") }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_SPAWN", message: "opencode could not be started" });
    });

    it("fails on a crash in the middle of paging without returning a partial result", async () => {
      const { lister } = setup((_args, page) => (page === 0 ? { stdout: pageJson(sessions(0, 1000), "n1") } : { code: 139, stdout: "" }));
      await expect(lister.list()).rejects.toMatchObject({ code: "E_EXIT" });
    });
  });

  describe("what is imported", () => {
    const list = async (...items: Record<string, unknown>[]) => setup(() => ({ stdout: pageJson(items) })).lister.list();

    it("maps the metadata fields and nothing else", async () => {
      const result = await list(sessionJson("ses_abc", { title: "Fix login", time: { created: 1_795_728_882_140, updated: 1_795_728_887_431 }, location: { directory: "/work/shop" } }));
      expect(result).toEqual({
        sessions: [{
          provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop", nativeTitle: "Fix login",
          nativeCreatedAt: new Date(1_795_728_882_140).toISOString(), nativeUpdatedAt: new Date(1_795_728_887_431).toISOString(),
        }],
        skipped: 0, skippedIds: [],
      });
      expect(JSON.stringify(result)).not.toContain("do not keep");
      expect(result.sessions[0]).not.toHaveProperty("gitBranch");
      expect(result.sessions[0]).not.toHaveProperty("sizeBytes");
    });

    it("ignores unknown fields and the ones Mirante never keeps", async () => {
      const result = await list(sessionJson("ses_abc", {
        permissions: [{ rule: "secret" }], revert: { diff: "secret" }, model: { id: "secret" }, agent: "secret", outcome: "secret", subpath: "secret", fork: { sessionID: "secret" }, brandNew: { x: 1 },
      }));
      expect(result.sessions).toHaveLength(1);
      expect(JSON.stringify(result)).not.toContain("secret");
    });

    it("skips a child session, counts it, and keeps its ID so an existing entry is not marked missing", async () => {
      const result = await list(sessionJson("ses_child", { parentID: "ses_parent" }), sessionJson("ses_root"));
      expect(result.sessions.map((session) => session.nativeSessionId)).toEqual(["ses_root"]);
      expect(result.skipped).toBe(1);
      expect(result.skippedIds).toEqual(["ses_child"]);
    });

    it("treats a null parentID as a root session", async () => {
      expect((await list(sessionJson("ses_root", { parentID: null }))).sessions).toHaveLength(1);
    });

    it("does not import an archived session, does not count it as skipped, and keeps its ID", async () => {
      const result = await list(sessionJson("ses_old", { time: { created: 1, updated: 2_000_000_000_000, archived: 1_795_728_887_431 } }), sessionJson("ses_live"));
      expect(result.sessions.map((session) => session.nativeSessionId)).toEqual(["ses_live"]);
      expect(result.skipped).toBe(0);
      expect(result.skippedIds).toEqual(["ses_old"]);
    });

    it("imports a session whose archived mark is null", async () => {
      expect((await list(sessionJson("ses_live", { time: { created: 1, updated: 2_000_000_000_000, archived: null } }))).sessions).toHaveLength(1);
    });

    it.each([
      ["an ID without the ses_ prefix", { id: "abc" }],
      ["an ID with a leading dash", { id: "-ses_x" }],
      ["no ID", { id: undefined }],
      ["an ID of the wrong type", { id: 5 }],
      ["no directory", { location: {} }],
      ["a relative directory", { location: { directory: "work/app" } }],
      ["a directory with control characters", { location: { directory: "/work/\u001b[31mapp" } }],
      ["no update time", { time: { created: 1 } }],
      ["an update time that is not a number", { time: { updated: "yesterday" } }],
      ["an update time outside the date range", { time: { updated: 1e20 } }],
    ])("skips a session with %s", async (_name, overrides) => {
      const result = await list(sessionJson("ses_ok", overrides));
      expect(result.sessions).toEqual([]);
      expect(result.skipped).toBe(1);
    });

    it("skips an item that is not an object, and keeps going", async () => {
      const result = await setup(() => ({ stdout: pageJson([null, 5, "text", sessionJson("ses_ok")]) })).lister.list();
      expect(result.sessions).toHaveLength(1);
      expect(result.skipped).toBe(3);
      expect(result.skippedIds).toEqual([]);
    });

    it("keeps the ID of a skipped session when it is valid", async () => {
      const result = await list(sessionJson("ses_nodir", { location: {} }));
      expect(result.skippedIds).toEqual(["ses_nodir"]);
    });

    it("leaves a missing creation time out, and gives no title for a missing or empty one", async () => {
      const result = await list(sessionJson("ses_a", { title: undefined, time: { updated: 1_795_728_887_431 } }), sessionJson("ses_b", { title: "   " }), sessionJson("ses_c", { title: 5 }));
      expect(result.sessions.map((session) => session.nativeTitle)).toEqual([undefined, undefined, undefined]);
      expect(result.sessions[0]).toMatchObject({ nativeCreatedAt: undefined });
    });

    it.each([
      "New session - 2026-11-26T10:20:30.123Z",
      "Child session - 2026-11-26T10:20:30.123Z",
    ])("drops OpenCode's placeholder title %j", async (title) => {
      expect((await list(sessionJson("ses_a", { title }))).sessions[0]?.nativeTitle).toBeUndefined();
    });

    it.each([
      "New session - yesterday",
      "My New session - 2026-11-26T10:20:30.123Z",
      "New session - 2026-11-26T10:20:30.123Z and more",
      "Fix the login form...",
    ])("keeps the title %j, which is not the placeholder", async (title) => {
      expect((await list(sessionJson("ses_a", { title }))).sessions[0]?.nativeTitle).toBe(title);
    });

    it("cleans control characters and escape sequences from a title and caps its length", async () => {
      const result = await list(sessionJson("ses_a", { title: "Fix\u001b[31m red\u0007\nline" }), sessionJson("ses_b", { title: "x".repeat(500) }));
      expect(result.sessions[0]?.nativeTitle).toBe("Fix red line");
      expect(result.sessions[1]?.nativeTitle).toHaveLength(200);
    });
  });

  it("maps one session directly too", () => {
    expect(mapOpencodeSession({ id: "ses_a", location: { directory: "/w" }, time: { updated: 1_795_728_887_431 } })?.provider).toBe("opencode");
    expect(mapOpencodeSession({})).toBeUndefined();
  });

  describe("exists", () => {
    const ID = "ses_de637c6f4ffehpeMi4sI54ZC4O";
    const lookup = (reply: Reply, version: Reply = { stdout: V2 }) => {
      const fake = scriptedOpencode((args) => (isVersion(args) ? version : reply));
      // A small budget, so that a hanging process is stopped after 0.4 s and not after the real 1.8 s.
      return { ...fake, lister: createOpencodeLister({ cli: CLI, spawnProcess: fake.spawnProcess, graceMs: 5, existsBudgetMs: 400 }) };
    };

    it("is true for a session OpenCode has, with the version check first and the session.get array", async () => {
      const { lister, calls } = lookup({ stdout: JSON.stringify({ data: { id: ID } }) });
      expect(await lister.exists?.(ID, "/work/app")).toBe(true);
      expect(calls.map((call) => call.args)).toEqual([["--version"], ["api", "session.get", "--param", `sessionID=${ID}`, "--standalone"]]);
    });

    it("is false only for a definite not-found", async () => {
      const { lister } = lookup({ stdout: JSON.stringify({ _tag: "SessionNotFoundError" }), code: 1 });
      expect(await lister.exists?.(ID, "/work/app")).toBe(false);
    });

    it.each([
      ["another error", { stdout: JSON.stringify({ _tag: "Other" }), code: 1 }],
      ["a crash", { code: 139 }],
      ["a hang", { hang: true }],
    ] as [string, Reply][])("throws, meaning unknown, for %s", async (_name, reply) => {
      const { lister } = lookup(reply);
      await expect(lister.exists?.(ID, "/work/app")).rejects.toMatchObject({ name: "OpencodeError" });
    });

    it.each([
      ["a version 1", { stdout: V1 }],
      ["opencode v1.9.0", { stdout: "opencode v1.9.0\n" }],
      ["unreadable output", { stdout: "welcome" }],
      ["empty output", { stdout: "" }],
      ["the placeholder script (exit 1)", { stdout: "postinstall script was not run", code: 1 }],
    ] as [string, Reply][])("throws ProviderUnsupportedError with the fixed notice for %s, and sends no api call", async (_name, version) => {
      const { lister, calls } = lookup({ stdout: "{}" }, version);
      const failure = await lister.exists?.(ID, "/work/app").catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ProviderUnsupportedError);
      expect((failure as Error).message).toBe("OpenCode 2.0 or newer is needed");
      expect(calls).toEqual([{ command: COMMAND, args: ["--version"] }]);
    });

    it.each([
      ["a version check that hangs", { hang: true }],
      ["a program that cannot start (ENOEXEC)", { error: errnoError("ENOEXEC") }],
      ["a program that went away (ENOENT)", { throws: errnoError("ENOENT") }],
    ] as [string, Reply][])("throws something other than ProviderUnsupportedError for %s, which is unknown", async (_name, version) => {
      const fake = scriptedOpencode((args) => (isVersion(args) ? version : { stdout: "{}" }));
      const lister = createOpencodeLister({ cli: CLI, spawnProcess: fake.spawnProcess, graceMs: 5, existsBudgetMs: 150 });
      const failure = await lister.exists?.(ID, "/work/app").catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(ProviderUnsupportedError);
    });

    describe("the whole budget, detection included", () => {
      const TOTAL = 300;
      const GRACE = 20;
      const slowCli = (milliseconds: number) => ({ env: { PATH }, isExecutable: async (file: string) => { await new Promise((resolve) => setTimeout(resolve, milliseconds)); return file === COMMAND; } });

      it("ends before the budget, with no child of ours alive, when detection is slow and the child ignores SIGTERM", async () => {
        const fake = scriptedOpencode(() => ({ hang: true, ignoreTerm: true }));
        const lister = createOpencodeLister({ cli: slowCli(150), spawnProcess: fake.spawnProcess, graceMs: GRACE, existsBudgetMs: TOTAL });
        const started = Date.now();
        await expect(lister.exists?.(ID, "/work/app")).rejects.toThrow();
        expect(Date.now() - started).toBeLessThan(TOTAL + 60);
        expect(fake.children).toHaveLength(1); // Only the version check started.
        expect(fake.children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
        expect(fake.children[0]?.exitCode).not.toBeUndefined();
      });

      it("starts nothing when detection alone uses the budget, and says unknown", async () => {
        const fake = scriptedOpencode(() => ({ stdout: V2 }));
        const lister = createOpencodeLister({ cli: slowCli(TOTAL * 2), spawnProcess: fake.spawnProcess, graceMs: GRACE, existsBudgetMs: TOTAL });
        const started = Date.now();
        const failure = await lister.exists?.(ID, "/work/app").catch((error: unknown) => error);
        expect(failure).not.toBeInstanceOf(ProviderUnsupportedError);
        expect(failure).toBeInstanceOf(Error);
        expect(Date.now() - started).toBeLessThan(TOTAL);
        expect(fake.calls).toEqual([]);
      });

      it("skips the lookup when the version check used up the budget", async () => {
        const fake = scriptedOpencode((args) => (isVersion(args) ? { hang: true } : { stdout: "{}" }));
        const lister = createOpencodeLister({ cli: CLI, spawnProcess: fake.spawnProcess, graceMs: GRACE, existsBudgetMs: TOTAL });
        await expect(lister.exists?.(ID, "/work/app")).rejects.toThrow();
        expect(fake.calls.map((call) => call.args)).toEqual([["--version"]]);
      });
    });
  });
});
