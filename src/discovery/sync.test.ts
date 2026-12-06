import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionCatalog } from "../catalog/catalog.js";
import type { CatalogEntry } from "../catalog/catalog.js";
import { FakeChild, fakeSpawn } from "../../test/fake-codex.js";
import { DEADLINE_MS, GRACE_MS } from "../providers/codex/app-server.js";
import { createClaudeLister } from "../providers/claude/lister.js";
import { createCodexLister } from "../providers/codex/lister.js";
import { fakeId } from "../../test/native-ids.js";
import { defaultTempRoots, LISTER_TIMEOUT_MS, passesFilters, syncCatalog } from "./sync.js";
import type { SyncOptions } from "./sync.js";
import { ProviderUnavailableError, ProviderUnsupportedError } from "../providers/types.js";
import type { DiscoveredSession, ListResult, SessionLister } from "../providers/types.js";

const NOW = "2026-11-18T12:00:00.000Z";
const LATER = "2026-11-19T12:00:00.000Z";
const NO_TEMP = ["/nowhere-temporary"];

function session(id: string, overrides: Partial<DiscoveredSession> = {}): DiscoveredSession {
  return { provider: "claude-code", nativeSessionId: id, projectPath: "/work/app", nativeUpdatedAt: "2026-11-17T10:00:00.000Z", ...overrides };
}

function lister(sessions: DiscoveredSession[], extra: Partial<ListResult> = {}, provider: SessionLister["provider"] = "claude-code"): SessionLister {
  return { provider, detect: async () => ({ cli: "found" as const }), list: async () => ({ sessions, skipped: 0, ...extra }) };
}

describe("syncCatalog", () => {
  let temporary: string;
  let file: string;
  let counter: number;
  let now: string;
  let catalog: SessionCatalog;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-sync-test-")));
    file = path.join(temporary, "data", "catalog.json");
    counter = 0;
    now = NOW;
    catalog = new SessionCatalog(file, { now: () => new Date(now), newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}` });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  const options = (overrides: Partial<SyncOptions> = {}): SyncOptions => ({ include: [], exclude: [], tempRoots: NO_TEMP, ...overrides });
  const sync = (listers: SessionLister[], overrides: Partial<SyncOptions> = {}) => syncCatalog(catalog, listers, options(overrides));
  const stored = async (): Promise<CatalogEntry[]> => catalog.list({ includeArchived: true });
  const byNative = async (id: string): Promise<CatalogEntry> => {
    const found = (await stored()).find((entry) => entry.nativeSessionId === id);
    if (!found) throw new Error(`no entry for ${id}`);
    return found;
  };

  it("adds a reported session as a discovered entry with its native fields", async () => {
    const outcome = await sync([lister([session(fakeId("s1"), { nativeTitle: "Fix login", nativeCreatedAt: "2026-11-16T09:00:00.000Z", gitBranch: "main" })])]);
    expect(outcome.counts).toEqual({ added: 1, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 });
    expect(outcome.failures).toEqual([]);
    expect(outcome.warnings).toEqual([]);
    expect(await byNative(fakeId("s1"))).toEqual({
      id: expect.any(String), provider: "claude-code", nativeSessionId: fakeId("s1"), projectPath: "/work/app", source: "discovered",
      native: { title: "Fix login", createdAt: "2026-11-16T09:00:00.000Z", updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "main" },
      missing: false, firstSeenAt: NOW, createdAt: NOW, updatedAt: NOW, archived: false,
    });
    expect((await byNative(fakeId("s1"))).title).toBeUndefined();
  });

  it("gives every new entry a distinct ID in one write", async () => {
    await sync([lister([session(fakeId("a")), session(fakeId("b")), session(fakeId("c"))])]);
    const entries = await stored();
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(3);
  });

  it("stores no title for an untitled session", async () => {
    await sync([lister([session(fakeId("s1"))])]);
    expect((await byNative(fakeId("s1"))).native).toEqual({ updatedAt: "2026-11-17T10:00:00.000Z" });
  });

  describe("filters", () => {
    it("excludes a project that equals or lies inside an excluded path, but not a sibling with the same prefix", async () => {
      const outcome = await sync([lister([
        session(fakeId("equal"), { projectPath: "/work/secret" }), session(fakeId("inside"), { projectPath: "/work/secret/sub/dir" }),
        session(fakeId("sibling"), { projectPath: "/work/secret-2" }), session(fakeId("..dots"), { projectPath: "/work/secret/..hidden" }),
      ])], { exclude: ["/work/secret"] });
      expect(outcome.counts).toMatchObject({ added: 1, filteredOut: 3 });
      expect((await stored()).map((entry) => entry.nativeSessionId)).toEqual([fakeId("sibling")]);
    });

    it("imports only included projects when the include list is not empty", async () => {
      const outcome = await sync([lister([session(fakeId("in"), { projectPath: "/work/app/pkg" }), session(fakeId("out"), { projectPath: "/other/app" })])], { include: ["/work/app"] });
      expect(outcome.counts).toMatchObject({ added: 1, filteredOut: 1 });
      expect((await stored()).map((entry) => entry.nativeSessionId)).toEqual([fakeId("in")]);
    });

    it("lets exclude win over include", async () => {
      const outcome = await sync([lister([session(fakeId("s"), { projectPath: "/work/app/vendor" })])], { include: ["/work/app"], exclude: ["/work/app/vendor"] });
      expect(outcome.counts).toMatchObject({ added: 0, filteredOut: 1 });
    });

    it("always excludes temporary directories, including the real one the tests run in", async () => {
      const real = await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-sync-project-"));
      try {
        const outcome = await syncCatalog(catalog, [lister([
          session(fakeId("real-tmp"), { projectPath: real }), session(fakeId("tmp"), { projectPath: "/tmp/x" }), session(fakeId("ptmp"), { projectPath: "/private/tmp/x" }),
          session(fakeId("var"), { projectPath: "/var/folders/ab/cd/T/x" }), session(fakeId("pvar"), { projectPath: "/private/var/folders/ab/cd/T/x" }),
          session(fakeId("kept"), { projectPath: "/work/app" }),
        ])], { include: [], exclude: [] });
        expect(outcome.counts).toMatchObject({ added: 1, filteredOut: 5 });
        expect((await stored()).map((entry) => entry.nativeSessionId)).toEqual([fakeId("kept")]);
      } finally {
        await fs.rm(real, { recursive: true, force: true });
      }
    });

    it("includes the resolved system temporary directory among the default roots", async () => {
      const roots = await defaultTempRoots();
      expect(roots).toEqual(expect.arrayContaining([await fs.realpath(os.tmpdir()), "/tmp", "/private/tmp", "/var/folders", "/private/var/folders"]));
      expect(passesFilters("/work/app", { include: [], exclude: [], tempRoots: roots })).toBe(true);
    });

    it("canonicalises an existing project with realpath and keeps a missing one as reported", async () => {
      const actual = path.join(temporary, "actual");
      await fs.mkdir(actual);
      const alias = path.join(temporary, "alias");
      await fs.symlink(actual, alias);
      await sync([lister([session(fakeId("alias"), { projectPath: alias }), session(fakeId("gone"), { projectPath: "/gone/for/good" })])]);
      expect((await byNative(fakeId("alias"))).projectPath).toBe(actual);
      expect((await byNative(fakeId("gone"))).projectPath).toBe("/gone/for/good");
    });

    it("matches an include path against the canonical project", async () => {
      const actual = path.join(temporary, "actual");
      await fs.mkdir(actual);
      const alias = path.join(temporary, "alias");
      await fs.symlink(actual, alias);
      const outcome = await sync([lister([session(fakeId("alias"), { projectPath: alias })])], { include: [actual] });
      expect(outcome.counts.added).toBe(1);
    });
  });

  describe("filter roots", () => {
    let actual: string;
    let alias: string;

    beforeEach(async () => {
      actual = path.join(temporary, "actual");
      alias = path.join(temporary, "alias");
      await fs.mkdir(actual);
      await fs.symlink(actual, alias);
    });

    it("excludes a project through a symlinked exclude root", async () => {
      const outcome = await sync([lister([session(fakeId("p"), { projectPath: actual })])], { exclude: [alias] });
      expect(outcome.counts).toMatchObject({ added: 0, filteredOut: 1 });
    });

    it("includes a project through a symlinked include root, and still leaves others out", async () => {
      const outcome = await sync([lister([session(fakeId("in"), { projectPath: actual }), session(fakeId("out"), { projectPath: "/other/app" })])], { include: [alias] });
      expect(outcome.counts).toMatchObject({ added: 1, filteredOut: 1 });
      expect((await stored()).map((entry) => entry.nativeSessionId)).toEqual([fakeId("in")]);
    });

    it("matches a root that did not exist when it was stored but is a symlink now", async () => {
      const later = path.join(temporary, "later");
      await fs.symlink(actual, later); // The stored root is `later`, as it was written when nothing existed there.
      const outcome = await sync([lister([session(fakeId("p"), { projectPath: actual })])], { exclude: [later] });
      expect(outcome.counts).toMatchObject({ added: 0, filteredOut: 1 });
    });

    it("still matches the stored spelling of a root that does not exist, for a project reported under it", async () => {
      const outcome = await sync([lister([session(fakeId("p"), { projectPath: "/gone/for/good/app" })])], { exclude: ["/gone/for/good"] });
      expect(outcome.counts).toMatchObject({ added: 0, filteredOut: 1 });
    });
  });

  describe("time budget", () => {
    function hangRealpathFor(target: string): void {
      const real = fs.realpath;
      vi.spyOn(fs, "realpath").mockImplementation(((candidate: string) =>
        candidate === target ? new Promise<string>(() => undefined) : real(candidate)) as unknown as typeof fs.realpath);
    }

    it("times out a provider whose project canonicalisation never settles", async () => {
      hangRealpathFor("/hung/project");
      const outcome = await sync([lister([session(fakeId("p"), { projectPath: "/hung/project" })])], { timeoutMs: 20 });
      expect(outcome.failures).toEqual([{ provider: "claude-code", message: "claude-code listing timed out after 20 ms", detail: "timed out after 20 ms" }]);
      await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("fails the sync, writing nothing, when temporary directory resolution never settles", async () => {
      hangRealpathFor(os.tmpdir());
      await expect(sync([lister([session(fakeId("p"))])], { tempRoots: undefined, timeoutMs: 20 })).rejects.toThrow("resolving project filters timed out after 20 ms");
      await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("reports the provider failures, not a rejection, when every provider fails while filters are still resolving", async () => {
      hangRealpathFor(os.tmpdir());
      const outcome = await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: async () => { throw new Error("down"); } }], { tempRoots: undefined, timeoutMs: 20 });
      expect(outcome.failures).toHaveLength(1);
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
  });

  describe("empty listings", () => {
    const WARNING = { provider: "claude-code", kind: "empty", message: "claude-code reported no sessions; existing entries were left unchanged" };

    it("does not mark seen entries missing when the provider lists nothing, and warns", async () => {
      await sync([lister([session(fakeId("a")), session(fakeId("b"))])]);
      const before = await fs.readFile(file, "utf8");
      now = LATER;
      const outcome = await sync([lister([])]);
      expect(outcome.counts).toEqual({ added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 });
      expect(outcome.warnings).toEqual([WARNING]);
      expect(outcome.failures).toEqual([]);
      expect(await fs.readFile(file, "utf8")).toBe(before);
    });

    it("does not warn when the catalog has nothing seen for the provider", async () => {
      expect((await sync([lister([])])).warnings).toEqual([]);
      await catalog.add({ provider: "claude-code", nativeSessionId: fakeId("by-hand"), projectPath: temporary, title: "Hand" });
      expect((await sync([lister([])])).warnings).toEqual([]);
      expect((await byNative(fakeId("by-hand"))).missing).toBe(false);
    });

    it("does not warn about entries that are already missing", async () => {
      await sync([lister([session(fakeId("a")), session(fakeId("b"))])]);
      await sync([lister([session(fakeId("a"))])]);
      expect((await byNative(fakeId("b"))).missing).toBe(true);
      await sync([lister([])]);
      await sync([lister([session(fakeId("b"))])]);
      expect((await byNative(fakeId("a"))).missing).toBe(true);
      expect((await sync([lister([])])).warnings).toEqual([WARNING]);
    });

    it("does not apply when the provider reported skipped sessions", async () => {
      await sync([lister([session(fakeId("a"))])]);
      const outcome = await sync([lister([], { skipped: 1 })]);
      expect(outcome.warnings).toEqual([]);
      expect(outcome.counts.markedMissing).toBe(1);
    });

    it("does not apply when a Codex result holds only archived threads: no warning, and an unlisted entry is marked missing", async () => {
      await sync([lister([session(fakeId("c1"), { provider: "codex" }), session(fakeId("c2"), { provider: "codex" })], {}, "codex")]);
      now = LATER;
      const archivedOnly = lister([], { skippedIds: [fakeId("c1")] }, "codex");
      const outcome = await sync([archivedOnly]);
      expect(outcome.warnings).toEqual([]);
      expect(outcome.counts.markedMissing).toBe(1);
      expect((await byNative(fakeId("c1"))).missing).toBe(false);
      expect((await byNative(fakeId("c2"))).missing).toBe(true);
    });

    it("treats a natively archived Claude session like an archived Codex thread: not imported, and an existing entry is not marked missing", async () => {
      const info = (sessionId: string, archived?: boolean) => ({ sessionId, summary: "unused", lastModified: Date.parse("2026-11-17T10:00:00.000Z"), cwd: "/work/app", ...(archived !== undefined ? { archived } : {}) });
      await sync([createClaudeLister(async () => [info(fakeId("s1")), info(fakeId("s2"))], {}, async () => undefined)]);
      now = LATER;
      const outcome = await sync([createClaudeLister(async () => [info(fakeId("s1"), true), info(fakeId("s2"), false), info(fakeId("s3"), true)], {}, async () => undefined)]);
      expect(outcome.counts).toEqual({ added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 });
      expect(outcome.warnings).toEqual([]);
      expect((await stored()).map((entry) => entry.nativeSessionId).sort()).toEqual([fakeId("s1"), fakeId("s2")].sort());
      expect((await byNative(fakeId("s1"))).missing).toBe(false);
    });

    it("protects only the provider that listed nothing", async () => {
      await sync([lister([session(fakeId("s1"))]), lister([session(fakeId("c1"), { provider: "codex" })], {}, "codex")]);
      const outcome = await sync([lister([]), lister([session(fakeId("c2"), { provider: "codex" })], {}, "codex")]);
      expect(outcome.warnings).toEqual([WARNING]);
      expect(outcome.counts).toMatchObject({ added: 1, markedMissing: 1 });
      expect((await byNative(fakeId("s1"))).missing).toBe(false);
      expect((await byNative(fakeId("c1"))).missing).toBe(true);
    });
  });

  describe("incomplete listings", () => {
    const WARNING = { provider: "codex", kind: "incomplete", message: "codex returned more sessions than Jarbas reads; missing sessions were not checked" };
    const codex = (id: string, overrides: Partial<DiscoveredSession> = {}): DiscoveredSession => session(fakeId(id), { provider: "codex", ...overrides });

    it("adds and refreshes entries, marks nothing missing, and warns with fixed text", async () => {
      await sync([lister([codex("a"), codex("b")], {}, "codex")]);
      now = LATER;
      const outcome = await sync([lister([codex("a", { nativeTitle: "New title" }), codex("c")], { complete: false }, "codex")]);
      expect(outcome.counts).toEqual({ added: 1, updated: 1, markedMissing: 0, skipped: 0, filteredOut: 0 });
      expect(outcome.warnings).toEqual([WARNING]);
      expect((await byNative(fakeId("b"))).missing).toBe(false);
      expect((await byNative(fakeId("a"))).native?.title).toBe("New title");
      expect((await byNative(fakeId("c"))).missing).toBe(false);
    });

    it("marks missing again once a complete listing follows, and a result with complete true is complete", async () => {
      await sync([lister([codex("a"), codex("b")], {}, "codex")]);
      expect((await sync([lister([codex("a")], { complete: true }, "codex")])).counts.markedMissing).toBe(1);
      expect((await byNative(fakeId("b"))).missing).toBe(true);
    });

    it("does not stop other providers from marking their own entries missing", async () => {
      await sync([lister([session(fakeId("s1")), session(fakeId("s2"))]), lister([codex("a")], {}, "codex")]);
      const outcome = await sync([lister([session(fakeId("s1"))]), lister([codex("a")], { complete: false }, "codex")]);
      expect(outcome.counts.markedMissing).toBe(1);
      expect((await byNative(fakeId("s2"))).missing).toBe(true);
    });

    it("does not add the empty-listing warning on top, for an incomplete empty result", async () => {
      await sync([lister([codex("a")], {}, "codex")]);
      expect((await sync([lister([], { complete: false }, "codex")])).warnings).toEqual([WARNING]);
    });
  });

  describe("a Codex that never answers", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
    afterEach(() => { vi.useRealTimers(); });

    it("reports the client's own fixed timeout, not the outer one, and kills the child before the budget ends", async () => {
      const child = new FakeChild();
      child.exitOnStdinEnd = false;
      child.ignored.add("SIGTERM");
      const hook = new EventEmitter();
      const codex = createCodexLister({
        spawnProcess: fakeSpawn(child).spawnProcess, processHook: hook,
        cli: { env: { PATH: "/opt/jarbas-test/bin" }, isExecutable: async (file) => file === "/opt/jarbas-test/bin/codex" },
      });
      const pending = sync([codex], { timeoutMs: undefined });
      await vi.advanceTimersByTimeAsync(DEADLINE_MS + GRACE_MS);
      expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
      expect(DEADLINE_MS + GRACE_MS).toBeLessThan(LISTER_TIMEOUT_MS);
      const outcome = await pending;
      expect(outcome.failures).toEqual([{ provider: "codex", message: "codex listing failed (AppServerError, code E_TIMEOUT)", detail: "AppServerError, code E_TIMEOUT" }]);
      expect(hook.listenerCount("exit")).toBe(0);
    });
  });

  describe("provider error text", () => {
    const SENTINEL = "SENTINEL fix my secret login flow";
    const failureFor = async (error: unknown): Promise<string | undefined> =>
      (await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: async () => { throw error; } }])).failures[0]?.message;

    it("reports only a fixed message and the error name, never the error message", async () => {
      expect(await failureFor(new TypeError(SENTINEL))).toBe("claude-code listing failed (TypeError)");
    });

    it("adds a short plain error code and drops anything else", async () => {
      expect(await failureFor(Object.assign(new Error(SENTINEL), { code: "ECONNRESET" }))).toBe("claude-code listing failed (Error, code ECONNRESET)");
      expect(await failureFor(Object.assign(new Error("x"), { code: SENTINEL }))).toBe("claude-code listing failed (Error)");
      expect(await failureFor(Object.assign(new Error("x"), { code: 42 }))).toBe("claude-code listing failed (Error)");
    });

    it("does not trust an error name that is not a short plain token, or a thrown non-error", async () => {
      expect(await failureFor(Object.assign(new Error("x"), { name: SENTINEL }))).toBe("claude-code listing failed (UnknownError)");
      expect(await failureFor(SENTINEL)).toBe("claude-code listing failed (UnknownError)");
    });
  });

  describe("merge rules", () => {
    it("refreshes native fields but never the user's title, purpose, archive flag, project, or source", async () => {
      await catalog.add({ provider: "claude-code", nativeSessionId: fakeId("s1"), projectPath: temporary, title: "My title", purpose: "My purpose" });
      const manual = await byNative(fakeId("s1"));
      await catalog.setArchived(manual.id, true);
      now = LATER;
      const outcome = await sync([lister([session(fakeId("s1"), { projectPath: "/somewhere/else", nativeTitle: "Native name", gitBranch: "dev" })])]);
      expect(outcome.counts).toMatchObject({ added: 0, updated: 1 });
      expect(await byNative(fakeId("s1"))).toMatchObject({
        title: "My title", purpose: "My purpose", archived: true, projectPath: temporary, source: "manual",
        native: { title: "Native name", gitBranch: "dev", updatedAt: "2026-11-17T10:00:00.000Z" }, firstSeenAt: LATER, missing: false,
      });
    });

    it("stores the reported size and refreshes it when only the size changes", async () => {
      await sync([lister([session(fakeId("s1"), { sizeBytes: 812 })])]);
      expect((await byNative(fakeId("s1"))).native?.sizeBytes).toBe(812);
      now = LATER;
      const outcome = await sync([lister([session(fakeId("s1"), { sizeBytes: 14540 })])]);
      expect(outcome.counts).toMatchObject({ updated: 1 });
      expect((await byNative(fakeId("s1"))).native?.sizeBytes).toBe(14540);
      const unchanged = await sync([lister([session(fakeId("s1"), { sizeBytes: 14540 })])]);
      expect(unchanged.counts).toMatchObject({ updated: 0 });
    });

    it("drops a stored size when the provider no longer reports one", async () => {
      await sync([lister([session(fakeId("s1"), { sizeBytes: 812 })])]);
      await sync([lister([session(fakeId("s1"))])]);
      expect((await byNative(fakeId("s1"))).native).toEqual({ updatedAt: "2026-11-17T10:00:00.000Z" });
    });

    it("keeps a hand-added entry as one entry rather than adding a duplicate", async () => {
      await catalog.add({ provider: "claude-code", nativeSessionId: fakeId("s1"), projectPath: temporary, title: "By hand" });
      await sync([lister([session(fakeId("s1"))])]);
      expect(await stored()).toHaveLength(1);
    });

    it("sets firstSeenAt once and never moves it when native fields change later", async () => {
      await sync([lister([session(fakeId("s1"), { nativeTitle: "Before" })])]);
      now = LATER;
      await sync([lister([session(fakeId("s1"), { nativeTitle: "After" })])]);
      expect(await byNative(fakeId("s1"))).toMatchObject({ firstSeenAt: NOW, native: { title: "After" } });
    });

    it("refreshes an existing entry whether or not the session passes the filters", async () => {
      await sync([lister([session(fakeId("s1"), { nativeTitle: "Before" })])]);
      now = LATER;
      const outcome = await sync([lister([session(fakeId("s1"), { nativeTitle: "After" })])], { exclude: ["/work"] });
      expect(outcome.counts).toMatchObject({ updated: 1, filteredOut: 0 });
      expect((await byNative(fakeId("s1"))).native?.title).toBe("After");
    });

    it("does not add a filtered session and leaves the catalog without a file", async () => {
      const outcome = await sync([lister([session(fakeId("s1"))])], { exclude: ["/work"] });
      expect(outcome.counts).toMatchObject({ added: 0, filteredOut: 1 });
      await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("marks a previously seen session as missing, keeps the entry, and clears the mark when it returns", async () => {
      await sync([lister([session(fakeId("keep")), session(fakeId("gone"))])]);
      now = LATER;
      const outcome = await sync([lister([session(fakeId("keep"))])]);
      expect(outcome.counts.markedMissing).toBe(1);
      expect(await byNative(fakeId("gone"))).toMatchObject({ missing: true, firstSeenAt: NOW });
      expect((await byNative(fakeId("keep"))).missing).toBe(false);
      const again = await sync([lister([session(fakeId("keep"))])]);
      expect(again.counts.markedMissing).toBe(0);
      await sync([lister([session(fakeId("keep")), session(fakeId("gone"))])]);
      expect(await byNative(fakeId("gone"))).toMatchObject({ missing: false, firstSeenAt: NOW });
    });

    it("counts a filtered-out but still reported session as present, not missing", async () => {
      await sync([lister([session(fakeId("s1"), { projectPath: "/work/app" })])]);
      await sync([lister([session(fakeId("s1"), { projectPath: "/work/app" })])], { exclude: ["/work/app"] });
      expect((await byNative(fakeId("s1"))).missing).toBe(false);
    });

    it("never marks hand-added entries that sync has not seen, or entries of a provider that did not list", async () => {
      await catalog.add({ provider: "claude-code", nativeSessionId: fakeId("by-hand"), projectPath: temporary, title: "Hand" });
      await catalog.add({ provider: "codex", nativeSessionId: fakeId("codex-one"), projectPath: temporary, title: "Codex" });
      await sync([lister([session(fakeId("other"))])]);
      expect((await byNative(fakeId("by-hand"))).missing).toBe(false);
      expect((await byNative(fakeId("codex-one"))).missing).toBe(false);
    });

    it("does not mark entries missing for a provider whose listing failed", async () => {
      await sync([lister([session(fakeId("s1"))])]);
      const outcome = await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: async () => { throw new Error("sdk down"); } }]);
      expect(outcome.failures).toEqual([{ provider: "claude-code", message: "claude-code listing failed (Error)", detail: "Error" }]);
      expect(outcome.counts.markedMissing).toBe(0);
      expect((await byNative(fakeId("s1"))).missing).toBe(false);
    });

    it("does not mark an entry missing when the provider reported it but it could not be mapped", async () => {
      await sync([lister([session(fakeId("s1"))])]);
      await sync([lister([], { skipped: 1, skippedIds: [fakeId("s1")] })]);
      expect((await byNative(fakeId("s1"))).missing).toBe(false);
    });

    it("never deletes entries", async () => {
      await sync([lister([session(fakeId("a")), session(fakeId("b"))])]);
      await sync([lister([])]);
      expect(await stored()).toHaveLength(2);
    });

    it("adds a session once when a provider repeats its ID", async () => {
      await sync([lister([session(fakeId("dup"), { nativeTitle: "One" }), session(fakeId("dup"), { nativeTitle: "Two" })])]);
      const entries = await stored();
      expect(entries).toHaveLength(1);
    });

    it("skips and counts sessions the catalog would reject, without failing the whole sync", async () => {
      await sync([lister([session(fakeId("poison"), { nativeTitle: "fine" })])]);
      const before = await fs.readFile(file, "utf8");
      const outcome = await sync([lister([
        session(fakeId("poison"), { nativeUpdatedAt: "+275760-09-13T00:00:00.000Z" }),
        session(fakeId("bad-title"), { nativeTitle: "x".repeat(201) }),
        session(fakeId("fine")),
      ], { skipped: 1 })]);
      expect(outcome.counts).toMatchObject({ added: 1, skipped: 3, markedMissing: 0 });
      expect((await byNative(fakeId("poison"))).native?.title).toBe("fine");
      expect(await fs.readFile(file, "utf8")).not.toBe(before);
      expect((await stored()).map((entry) => entry.nativeSessionId).sort()).toEqual([fakeId("fine"), fakeId("poison")].sort());
    });

    it("skips and counts a session whose ID does not have its provider's shape, and does not mark an entry with that ID missing", async () => {
      await catalog.add({ provider: "claude-code", nativeSessionId: "odd id", projectPath: temporary, title: "Hand" });
      const outcome = await sync([lister([
        session("odd id", { nativeTitle: "Refreshed" }),
        session("a/../b;$(x)"),
        session(fakeId("x", "opencode")),
        session(fakeId("fine")),
      ])]);
      expect(outcome.counts).toEqual({ added: 1, updated: 0, markedMissing: 0, skipped: 3, filteredOut: 0 });
      expect((await stored()).map((entry) => entry.nativeSessionId).sort()).toEqual([fakeId("fine"), "odd id"].sort());
      const odd = await byNative("odd id");
      expect(odd.missing).toBe(false);
      expect(odd.native).toBeUndefined();
    });
  });

  describe("writes", () => {
    it("writes nothing when nothing changed, and never moves firstSeenAt", async () => {
      await sync([lister([session(fakeId("s1"), { nativeTitle: "T" })])]);
      const before = await fs.readFile(file, "utf8");
      const modified = (await fs.stat(file)).mtimeMs;
      now = LATER;
      const outcome = await sync([lister([session(fakeId("s1"), { nativeTitle: "T" })])]);
      expect(outcome.counts).toEqual({ added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 });
      expect(await fs.readFile(file, "utf8")).toBe(before);
      expect((await fs.stat(file)).mtimeMs).toBe(modified);
      expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
    });

    it("creates neither the data directory nor a lock when there is nothing to write", async () => {
      await sync([lister([])]);
      await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("is one write for a whole merge, producing a version 2 file with private modes", async () => {
      const rename = vi.spyOn(fs, "rename");
      await sync([lister([session(fakeId("a")), session(fakeId("b")), session(fakeId("c"))])]);
      expect(rename).toHaveBeenCalledTimes(1);
      expect(await stored()).toHaveLength(3);
      expect(JSON.parse(await fs.readFile(file, "utf8")).version).toBe(2);
      expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
      expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    });

    it("migrates a version 1 catalog on the first sync that changes something and keeps its entries", async () => {
      await fs.mkdir(path.dirname(file));
      const v1 = { id: "00000000-0000-4000-8000-0000000000aa", provider: "codex", nativeSessionId: fakeId("old"), projectPath: "/work/old", title: "Old", createdAt: NOW, updatedAt: NOW, archived: false };
      await fs.writeFile(file, JSON.stringify({ version: 1, entries: [v1] }));
      await sync([lister([session(fakeId("fresh"))])]);
      const parsed = JSON.parse(await fs.readFile(file, "utf8"));
      expect(parsed.version).toBe(2);
      expect(parsed.entries.map((entry: CatalogEntry) => entry.nativeSessionId)).toEqual([fakeId("old"), fakeId("fresh")]);
      expect(parsed.entries[0]).toMatchObject({ source: "manual", missing: false, title: "Old" });
    });

    it("rejects while another writer holds the lock, and leaves the lock alone", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(`${file}.lock`, "owned by another writer", { mode: 0o600 });
      await expect(sync([lister([session(fakeId("s1"))])])).rejects.toThrow("Catalog is locked");
      expect(await fs.readFile(`${file}.lock`, "utf8")).toBe("owned by another writer");
    });

    it("still succeeds under a held lock when nothing would change", async () => {
      await sync([lister([session(fakeId("s1"))])]);
      await fs.writeFile(`${file}.lock`, "owned by another writer", { mode: 0o600 });
      await expect(sync([lister([session(fakeId("s1"))])])).resolves.toMatchObject({ counts: { updated: 0 } });
    });

    it("leaves an invalid catalog untouched and reports it", async () => {
      await fs.mkdir(path.dirname(file));
      await fs.writeFile(file, "not json");
      await expect(sync([lister([session(fakeId("s1"))])])).rejects.toThrow("invalid or unsupported");
      expect(await fs.readFile(file, "utf8")).toBe("not json");
    });
  });

  describe("provider failures", () => {
    it("reports a failing provider and writes nothing", async () => {
      const outcome = await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: async () => { throw new Error("boom"); } }]);
      expect(outcome).toEqual({
        counts: { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 },
        listed: [], unavailable: [], unsupported: [],
        failures: [{ provider: "claude-code", message: "claude-code listing failed (Error)", detail: "Error" }], warnings: [],
      });
      await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("times out a listing that never settles", async () => {
      const outcome = await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: () => new Promise<ListResult>(() => undefined) }], { timeoutMs: 20 });
      expect(outcome.failures).toEqual([{ provider: "claude-code", message: expect.stringContaining("timed out after 20 ms"), detail: "timed out after 20 ms" }]);
    });

    it("merges the providers that succeeded when another fails", async () => {
      const outcome = await sync([
        { provider: "codex", detect: async () => ({ cli: "found" as const }), list: async () => { throw new Error("codex missing"); } },
        lister([session(fakeId("s1"))]),
      ]);
      expect(outcome.counts.added).toBe(1);
      expect(outcome.failures).toEqual([{ provider: "codex", message: "codex listing failed (Error)", detail: "Error" }]);
    });

    it("reports how many sessions each provider listed, before filters", async () => {
      const outcome = await sync([lister([session(fakeId("s1")), session(fakeId("s2"), { projectPath: "/nowhere-temporary/x" })]), lister([], {}, "codex")]);
      expect(outcome.listed).toEqual([{ provider: "claude-code", sessions: 2 }, { provider: "codex", sessions: 0 }]);
    });

    it("treats a provider that turns out to be missing as unavailable, not as a failure, and keeps its entries", async () => {
      await sync([lister([session(fakeId("c1"), { provider: "codex" })], {}, "codex")]);
      now = LATER;
      const missing: SessionLister = { provider: "codex", detect: async () => ({ cli: "found" }), list: async () => { throw new ProviderUnavailableError(); } };
      const outcome = await sync([missing, lister([session(fakeId("s1"))])]);
      expect(outcome.unavailable).toEqual(["codex"]);
      expect(outcome.failures).toEqual([]);
      expect(outcome.listed).toEqual([{ provider: "claude-code", sessions: 1 }]);
      expect((await catalog.list({ includeArchived: true })).find((entry) => entry.nativeSessionId === fakeId("c1"))?.missing).toBe(false);
    });

    it("reports a provider whose program is too old as unsupported with its fixed notice, not as a failure, and keeps its entries", async () => {
      await sync([lister([session(fakeId("o1", "opencode"), { provider: "opencode" })], {}, "opencode")]);
      now = LATER;
      const old: SessionLister = { provider: "opencode", detect: async () => ({ cli: "found" }), list: async () => { throw new ProviderUnsupportedError("OpenCode 2.0 or newer is needed"); } };
      const outcome = await sync([old, lister([session(fakeId("s1"))])]);
      expect(outcome.unsupported).toEqual([{ provider: "opencode", message: "OpenCode 2.0 or newer is needed" }]);
      expect(outcome.failures).toEqual([]);
      expect(outcome.unavailable).toEqual([]);
      expect(outcome.listed).toEqual([{ provider: "claude-code", sessions: 1 }]);
      expect((await catalog.list({ includeArchived: true })).find((entry) => entry.nativeSessionId === fakeId("o1", "opencode"))?.missing).toBe(false);
    });

    it("does not leak an unhandled rejection when a timed-out listing later fails", async () => {
      let reject: (error: Error) => void = () => undefined;
      const slow = new Promise<ListResult>((_, fail) => { reject = fail; });
      await sync([{ provider: "claude-code", detect: async () => ({ cli: "found" as const }), list: () => slow }], { timeoutMs: 10 });
      reject(new Error("late failure"));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  });
});
