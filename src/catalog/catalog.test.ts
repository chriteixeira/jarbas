import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalProject, catalogEntrySchema, displayTitle, isNativeId, nativeIdFor, providerSchema, SessionCatalog } from "./catalog.js";
import type { AddSession } from "./catalog.js";

const ID = "00000000-0000-4000-8000-000000000001";
const OTHER_ID = "00000000-0000-4000-8000-000000000002";
const INITIAL_TIME = "2026-11-11T12:00:00.000Z";

describe("SessionCatalog", () => {
  let temporary: string;
  let file: string;
  let project: string;
  let catalog: SessionCatalog;
  let input: AddSession;
  let now: string;

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-catalog-test-"));
    project = await fs.realpath(temporary);
    file = path.join(project, "private", "catalog.json");
    now = INITIAL_TIME;
    catalog = new SessionCatalog(file, { newId: () => ID, now: () => new Date(now) });
    input = { provider: "codex", nativeSessionId: "opaque native id", projectPath: project, title: "Auth repair", purpose: "Repair login" };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(temporary, { recursive: true, force: true });
  });

  it("reads a missing catalog as empty without creating files or directories", async () => {
    expect(await catalog.list()).toEqual([]);
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("registers metadata with distinct IDs, private permissions and no leftover artifacts", async () => {
    const entry = await catalog.add(input);
    expect(entry).toEqual({ ...input, id: ID, source: "manual", missing: false, createdAt: INITIAL_TIME, updatedAt: INITIAL_TIME, archived: false });
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
    expect(await catalog.show(ID)).toEqual(entry);
  });

  it("canonicalizes project aliases and paths with spaces", async () => {
    const actual = path.join(project, "project with spaces");
    const alias = path.join(project, "alias");
    await fs.mkdir(actual);
    await fs.symlink(actual, alias);
    expect(await canonicalProject("alias", project)).toBe(actual);
    expect((await catalog.add({ ...input, projectPath: alias })).projectPath).toBe(actual);
  });

  it("rejects a project that is missing or is a regular file with a fixed text that never carries the path", async () => {
    const missing = path.join(project, "missing-sentinel-folder");
    const failure = await canonicalProject(missing, project).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("Project must be an existing directory");
    await expect(catalog.add({ ...input, projectPath: missing })).rejects.toThrow(/^Project must be an existing directory$/);
    const plainFile = path.join(project, "plain");
    await fs.writeFile(plainFile, "text");
    await expect(catalog.add({ ...input, projectPath: plainFile })).rejects.toThrow("existing directory");
  });

  it("keeps the loose ID rule for stored entries: an entry with an odd ID loads, lists, and can be removed", async () => {
    const odd = { ...input, nativeSessionId: "a b/../$(x);`y`" };
    await catalog.add(odd);
    expect((await catalog.list()).map((entry) => entry.nativeSessionId)).toEqual([odd.nativeSessionId]);
    await catalog.remove(ID);
    expect(await catalog.list()).toEqual([]);
  });

  it("returns duplicate references unchanged, including archived metadata", async () => {
    await catalog.add(input);
    await catalog.setArchived(ID, true);
    const before = await fs.readFile(file, "utf8");
    now = "2026-11-12T12:00:00.000Z";
    const result = await catalog.add({ ...input, title: "Do not replace", purpose: "Do not replace" });
    expect(result.title).toBe(input.title);
    expect(result.archived).toBe(true);
    expect(await fs.readFile(file, "utf8")).toBe(before);
  });

  it("refuses to relink a native session to a different project", async () => {
    await catalog.add(input);
    const otherProject = path.join(project, "other");
    await fs.mkdir(otherProject);
    const before = await fs.readFile(file, "utf8");
    await expect(catalog.add({ ...input, projectPath: otherProject })).rejects.toThrow("different project");
    expect(await fs.readFile(file, "utf8")).toBe(before);
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("allows the same native ID for different providers and orders equal timestamps by catalog ID", async () => {
    await new SessionCatalog(file, { newId: () => OTHER_ID, now: () => new Date(now) }).add(input);
    await catalog.add({ ...input, provider: "claude-code" });
    expect((await catalog.list()).map((entry) => entry.id)).toEqual([ID, OTHER_ID]);
    expect(await catalog.list({ provider: "codex" })).toHaveLength(1);
  });

  it("stores an OpenCode entry, finds it by provider, and still rejects an unknown provider", async () => {
    const entry = await catalog.add({ ...input, provider: "opencode", nativeSessionId: "ses_de637c6f4ffehpeMi4sI54ZC4O" });
    expect(entry.provider).toBe("opencode");
    expect(await catalog.list({ provider: "opencode" })).toHaveLength(1);
    expect(await catalog.list({ provider: "codex" })).toHaveLength(0);
    expect(providerSchema.safeParse("opencode").success).toBe(true);
    expect(providerSchema.safeParse("opencode2").success).toBe(false);
    expect(providerSchema.safeParse("gemini").success).toBe(false);
  });

  it("searches metadata case-insensitively and filters project/provider", async () => {
    await catalog.add(input);
    for (const search of ["AUTH", "LOGIN", "opaque", "codex", project, ID]) {
      expect(await catalog.list({ search })).toHaveLength(1);
    }
    expect(await catalog.list({ search: "not found" })).toEqual([]);
    expect(await catalog.list({ projectPath: project })).toHaveLength(1);
    expect(await catalog.list({ projectPath: path.join(project, "other") })).toEqual([]);
    expect(await catalog.list({ provider: "claude-code" })).toEqual([]);
  });

  it("renames and archives local metadata only with idempotent timestamps", async () => {
    const original = await catalog.add(input);
    now = "2026-11-12T12:00:00.000Z";
    const renamed = await catalog.rename(ID, "New title");
    expect(renamed).toMatchObject({ title: "New title", createdAt: original.createdAt, updatedAt: now, nativeSessionId: input.nativeSessionId });
    now = "2026-11-13T12:00:00.000Z";
    expect((await catalog.rename(ID, "New title")).updatedAt).toBe(renamed.updatedAt);
    const archived = await catalog.setArchived(ID, true);
    expect(await catalog.list()).toEqual([]);
    expect(await catalog.list({ includeArchived: true })).toEqual([archived]);
    now = "2026-11-14T12:00:00.000Z";
    expect((await catalog.setArchived(ID, true)).updatedAt).toBe(archived.updatedAt);
    expect((await catalog.setArchived(ID, false)).updatedAt).toBe(now);
    expect(await catalog.list()).toHaveLength(1);
  });

  it("orders newer catalog metadata edits first", async () => {
    await catalog.add(input);
    now = "2026-11-12T12:00:00.000Z";
    await new SessionCatalog(file, { newId: () => OTHER_ID, now: () => new Date(now) }).add({ ...input, nativeSessionId: "another" });
    expect((await catalog.list()).map((entry) => entry.id)).toEqual([OTHER_ID, ID]);
  });

  it.each(["", " ", "--resume", " leading", "trailing ", "bad\nline", "bad\u001b[31m", "bad\u202e", "x".repeat(513)])("rejects unsafe/invalid native ID %j", async (nativeSessionId) => {
    await expect(catalog.add({ ...input, nativeSessionId })).rejects.toThrow();
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["", "   ", "tab\t", "line\u2028separator", "x".repeat(501)])("rejects invalid local labels %j", async (title) => {
    await expect(catalog.add({ ...input, title })).rejects.toThrow();
    await expect(catalog.add({ ...input, purpose: title })).rejects.toThrow();
  });

  it.each(["rename", "archive", "unarchive"])("fails %s on a missing catalog without creating the data directory or any file", async (operation) => {
    const run = operation === "rename" ? () => catalog.rename(ID, "Missing") : () => catalog.setArchived(ID, operation === "archive");
    await expect(run()).rejects.toThrow(`Catalog entry not found: ${ID}`);
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("still creates the data directory privately when add targets a missing catalog", async () => {
    await catalog.add(input);
    expect((await fs.stat(path.dirname(file))).mode & 0o777).toBe(0o700);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
  });

  it("canonicalizes a relative project against the injected cwd, not process.cwd()", async () => {
    const injected = path.join(project, "injected-cwd");
    await fs.mkdir(path.join(injected, "app"), { recursive: true });
    expect(path.resolve(".")).not.toBe(injected);
    const scoped = new SessionCatalog(file, { newId: () => ID, now: () => new Date(now), cwd: injected });
    const entry = await scoped.add({ ...input, projectPath: "app" });
    expect(entry.projectPath).toBe(path.join(injected, "app"));
  });

  it("resolves a relative catalog path against the injected cwd, not process.cwd()", async () => {
    const injected = path.join(project, "injected-cwd");
    await fs.mkdir(injected, { recursive: true });
    const relative = path.join("relative-data", "catalog.json");
    const scoped = new SessionCatalog(relative, { newId: () => ID, now: () => new Date(now), cwd: injected });
    expect(scoped.file).toBe(path.join(injected, relative));
    await scoped.add(input);
    expect((await fs.stat(path.join(injected, relative))).isFile()).toBe(true);
    await expect(fs.stat(path.resolve(relative))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects invalid catalog IDs and unknown entries without creating data", async () => {
    await expect(catalog.show("native id")).rejects.toThrow();
    await expect(catalog.rename(OTHER_ID, "Missing")).rejects.toThrow("not found");
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([
    "not json, private transcript must not be echoed",
    JSON.stringify({ version: 3 }),
    JSON.stringify({ version: "2", entries: [] }),
    JSON.stringify({ version: 3, entries: {} }),
    JSON.stringify({ version: 3, entries: ["not an entry"] }),
    JSON.stringify({ version: 3, entries: [{ provider: 7 }] }),
    JSON.stringify({ version: 1, entries: [], future: true }),
    JSON.stringify({ version: 1, entries: [{ title: "partial" }] }),
  ])("preserves invalid/unsupported catalog bytes and releases the lock", async (content) => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, content);
    await expect(catalog.list()).rejects.toThrow("invalid or unsupported");
    await expect(catalog.add(input)).rejects.toThrow("file left unchanged");
    expect(await fs.readFile(file, "utf8")).toBe(content);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });

  it.each(["duplicate-id", "duplicate-native", "wrong-type-field", "unsafe-title", "invalid-timestamp"])("rejects stored %s without silently rewriting", async (variant) => {
    const entry = await catalog.add(input);
    const other = { ...entry, id: OTHER_ID, nativeSessionId: "other" };
    const entries = variant === "duplicate-id" ? [entry, { ...other, id: ID }]
      : variant === "duplicate-native" ? [entry, { ...other, nativeSessionId: entry.nativeSessionId }]
        : variant === "wrong-type-field" ? [{ ...entry, archived: "yes", future: "keep" }]
          : variant === "unsafe-title" ? [{ ...entry, title: "unsafe\u001b" }]
            : [{ ...entry, updatedAt: "yesterday" }];
    const content = JSON.stringify({ version: 2, entries });
    await fs.writeFile(file, content);
    await expect(catalog.rename(ID, "New")).rejects.toThrow("invalid or unsupported");
    expect(await fs.readFile(file, "utf8")).toBe(content);
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses lock contention without stealing or deleting an existing lock", async () => {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(`${file}.lock`, "owned by another writer", { mode: 0o600 });
    await expect(catalog.add(input)).rejects.toThrow("Catalog is locked");
    expect(await fs.readFile(`${file}.lock`, "utf8")).toBe("owned by another writer");
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("serializes competing writers rather than losing an accepted update", async () => {
    const other = new SessionCatalog(file, { newId: () => OTHER_ID });
    const results = await Promise.allSettled([catalog.add(input), other.add({ ...input, nativeSessionId: "other" })]);
    const successes = results.filter((result) => result.status === "fulfilled").length;
    expect(successes).toBeGreaterThanOrEqual(1);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ message: expect.stringContaining("Catalog is locked") });
    }
    const stored = await catalog.list();
    expect(stored).toHaveLength(successes);
    if (results[0]?.status === "rejected") await catalog.add(input);
    if (results[1]?.status === "rejected") await other.add({ ...input, nativeSessionId: "other" });
    expect(await catalog.list()).toHaveLength(2);
  });

  it("rejects a catalog symlink without reading or modifying its target", async () => {
    await fs.mkdir(path.dirname(file));
    const target = path.join(project, "target");
    await fs.writeFile(target, "secret");
    await fs.symlink(target, file);
    await expect(catalog.list()).rejects.toThrow("not a regular file");
    await expect(catalog.add(input)).rejects.toThrow("not a regular file");
    expect(await fs.readFile(target, "utf8")).toBe("secret");
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects symlink parents and symlink locks", async () => {
    await fs.mkdir(path.join(project, "real"));
    await fs.symlink(path.join(project, "real"), path.dirname(file));
    await expect(catalog.add(input)).rejects.toThrow("not a symlink");
    await fs.unlink(path.dirname(file));
    await fs.mkdir(path.dirname(file));
    await fs.symlink(path.join(project, "missing-target"), `${file}.lock`);
    await expect(catalog.add(input)).rejects.toThrow("locked");
    expect((await fs.lstat(`${file}.lock`)).isSymbolicLink()).toBe(true);
  });

  it("does not treat a directory target as an empty missing catalog", async () => {
    await fs.mkdir(file, { recursive: true });
    await expect(catalog.list()).rejects.toThrow("not a regular file");
    await expect(catalog.add(input)).rejects.toThrow("not a regular file");
    expect((await fs.stat(file)).isDirectory()).toBe(true);
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["create", "write", "rename"])("preserves the published catalog and releases owned artifacts on temp %s failure", async (failure) => {
    await catalog.add(input);
    const before = await fs.readFile(file, "utf8");
    const open = fs.open;
    const message = `simulated ${failure} failure`;
    if (failure === "rename") vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error(message));
    else vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      if (!String(args[0]).endsWith(".tmp")) return open(...args);
      if (failure === "create") throw new Error(message);
      const handle = await open(...args);
      vi.spyOn(handle, "writeFile").mockRejectedValueOnce(new Error(message));
      return handle;
    });
    await expect(catalog.rename(ID, "A changed title")).rejects.toThrow(message);
    expect(await fs.readFile(file, "utf8")).toBe(before);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });

  it("creates lock and temporary files privately while a mutation is in flight", async () => {
    const open = fs.open;
    const modes: number[] = [];
    vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args);
      // Only the creating opens ("wx"). The release also opens the lock for reading, to check that it is still its own.
      const creating = typeof args[1] === "string";
      if (creating && (String(args[0]).endsWith(".tmp") || String(args[0]).endsWith(".lock"))) modes.push((await handle.stat()).mode & 0o777);
      return handle;
    });
    await catalog.add(input);
    expect(modes).toEqual([0o600, 0o600]);
  });

  it("does not reinterpret permission errors as an empty catalog", async () => {
    await catalog.add(input);
    const open = fs.open;
    vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      if (args[0] === file) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return open(...args);
    });
    await expect(catalog.list()).rejects.toThrow("denied");
    await expect(catalog.rename(ID, "Nope")).rejects.toThrow("denied");
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });
});

describe("SessionCatalog version 2", () => {
  let temporary: string;
  let file: string;
  let project: string;
  let ids: number;
  let catalog: SessionCatalog;
  const nextId = (): string => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
  const v1Entry = (id: string, nativeSessionId: string) => ({
    id, provider: "codex", nativeSessionId, projectPath: "/work/app", title: "Old title",
    createdAt: INITIAL_TIME, updatedAt: INITIAL_TIME, archived: false,
  });

  beforeEach(async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-catalog-v2-test-"));
    project = await fs.realpath(temporary);
    file = path.join(project, "private", "catalog.json");
    ids = 0;
    catalog = new SessionCatalog(file, { newId: nextId, now: () => new Date(INITIAL_TIME) });
  });

  afterEach(async () => {
    await fs.rm(temporary, { recursive: true, force: true });
  });

  async function writeRaw(content: unknown): Promise<string> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const text = typeof content === "string" ? content : JSON.stringify(content, null, 2);
    await fs.writeFile(file, text);
    return text;
  }

  const discovered = (id: string, nativeSessionId: string, native: object) => ({
    id, provider: "claude-code", nativeSessionId, projectPath: "/work/app", source: "discovered", native, missing: false,
    createdAt: INITIAL_TIME, updatedAt: INITIAL_TIME, archived: false,
  });

  it("reads a version 1 catalog as manual, present entries without rewriting the file", async () => {
    const text = await writeRaw({ version: 1, entries: [v1Entry(ID, "a")] });
    expect(await catalog.list()).toEqual([{ ...v1Entry(ID, "a"), source: "manual", missing: false }]);
    expect(await catalog.show(ID)).toMatchObject({ source: "manual", missing: false });
    expect(await fs.readFile(file, "utf8")).toBe(text);
  });

  it("migrates a version 1 catalog to version 2 on the first write and keeps every entry", async () => {
    await writeRaw({ version: 1, entries: [v1Entry(ID, "a"), v1Entry(OTHER_ID, "b")] });
    await catalog.rename(ID, "Renamed");
    const stored = JSON.parse(await fs.readFile(file, "utf8"));
    expect(stored.version).toBe(2);
    expect(stored.entries).toHaveLength(2);
    expect(stored.entries.every((entry: { source: string; missing: boolean }) => entry.source === "manual" && entry.missing === false)).toBe(true);
    expect(stored.entries[0]).toMatchObject({ id: ID, title: "Renamed" });
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });

  it("leaves the version 1 original in place when the migrating write fails", async () => {
    const text = await writeRaw({ version: 1, entries: [v1Entry(ID, "a")] });
    vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error("simulated rename failure"));
    await expect(catalog.rename(ID, "Renamed")).rejects.toThrow("simulated rename failure");
    vi.restoreAllMocks();
    expect(await fs.readFile(file, "utf8")).toBe(text);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });

  it("loads a version 2 file whose native fields have no size", async () => {
    const text = await writeRaw({ version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, gitBranch: "main" })] });
    expect((await catalog.show(ID)).native).toEqual({ updatedAt: INITIAL_TIME, gitBranch: "main" });
    expect(await fs.readFile(file, "utf8")).toBe(text);
  });

  it("keeps a stored size through a read and a write", async () => {
    await writeRaw({ version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, sizeBytes: 1468006 })] });
    expect((await catalog.show(ID)).native?.sizeBytes).toBe(1468006);
    await catalog.rename(ID, "Renamed");
    const stored = JSON.parse(await fs.readFile(file, "utf8"));
    expect(stored.version).toBe(2);
    expect(stored.entries[0].native).toEqual({ updatedAt: INITIAL_TIME, sizeBytes: 1468006 });
    expect((await catalog.show(ID)).native?.sizeBytes).toBe(1468006);
  });

  it.each([
    ["a version 1 entry with a version 2 field", { version: 1, entries: [{ ...v1Entry(ID, "a"), source: "manual" }] }],
    ["a version 1 entry without a title", { version: 1, entries: [{ ...v1Entry(ID, "a"), title: undefined }] }],
    ["duplicate version 1 entries", { version: 1, entries: [v1Entry(ID, "a"), v1Entry(OTHER_ID, "a")] }],
    ["an unsafe native title", { version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, title: "bad\u001b[31m" })] }],
    ["a native title over 200 characters", { version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, title: "x".repeat(201) })] }],
    ["a negative size", { version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, sizeBytes: -1 })] }],
    ["a fractional size", { version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, sizeBytes: 1.5 })] }],
    ["a size given as text", { version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, sizeBytes: "12" })] }],
    ["a version 2 entry without a source", { version: 2, entries: [{ ...v1Entry(ID, "a"), missing: false }] }],
  ])("rejects %s and leaves the bytes unchanged", async (_name, content) => {
    const text = await writeRaw(content);
    await expect(catalog.list()).rejects.toThrow("invalid or unsupported");
    await expect(catalog.rename(ID, "New")).rejects.toThrow("invalid or unsupported");
    expect(await fs.readFile(file, "utf8")).toBe(text);
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("shows an untitled entry as Untitled, then the native title, then the user's title", async () => {
    await writeRaw({ version: 2, entries: [
      discovered(ID, "a", { updatedAt: INITIAL_TIME }),
      discovered(OTHER_ID, "b", { updatedAt: INITIAL_TIME, title: "Native name" }),
    ] });
    const entries = await catalog.list();
    const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry]));
    expect(displayTitle(byId[ID]!)).toBe("Untitled");
    expect(displayTitle(byId[OTHER_ID]!)).toBe("Native name");
    expect(displayTitle({ ...byId[OTHER_ID]!, title: "Mine" })).toBe("Mine");
    await catalog.rename(OTHER_ID, "Mine");
    expect(displayTitle(await catalog.show(OTHER_ID))).toBe("Mine");
  });

  it("sorts by native activity when known, else catalog update time, then ID", async () => {
    const third = "00000000-0000-4000-8000-000000000003";
    await writeRaw({ version: 2, entries: [
      { ...discovered(ID, "old-native", { updatedAt: "2026-01-01T00:00:00.000Z" }), updatedAt: "2026-12-01T00:00:00.000Z" },
      discovered(OTHER_ID, "new-native", { updatedAt: "2026-06-01T00:00:00.000Z" }),
      { ...v1Entry(third, "manual-only"), source: "manual", missing: false, updatedAt: "2026-09-01T00:00:00.000Z" },
    ] });
    expect((await catalog.list()).map((entry) => entry.id)).toEqual([third, OTHER_ID, ID]);
  });

  it("searches the native title", async () => {
    await writeRaw({ version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME, title: "Payment retries" })] });
    expect(await catalog.list({ search: "PAYMENT" })).toHaveLength(1);
    expect(await catalog.list({ search: "refunds" })).toEqual([]);
  });

  it("transact writes one version 2 file with the new entries and returns the result", async () => {
    const result = await catalog.transact((entries, context) => {
      entries.push(catalogEntrySchema.parse({
        id: context.newId(), provider: "claude-code", nativeSessionId: "n1", projectPath: "/work/app", source: "discovered",
        native: { updatedAt: context.now }, missing: false, createdAt: context.now, updatedAt: context.now, archived: false,
      }));
      return { result: "done", changed: true };
    });
    expect(result).toBe("done");
    const stored = JSON.parse(await fs.readFile(file, "utf8"));
    expect(stored.version).toBe(2);
    expect(stored.entries).toHaveLength(1);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
  });

  it("transact applies its change to what is on disk under the lock, so another writer's update is not lost", async () => {
    await writeRaw({ version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME })] });
    const other = new SessionCatalog(file, { now: () => new Date(INITIAL_TIME), newId: () => "00000000-0000-4000-8000-0000000000ff" });
    // The other writer finishes after transact has previewed its change and before it takes the lock.
    vi.spyOn(fs, "mkdir").mockImplementationOnce(async () => {
      await other.add({ provider: "claude-code", nativeSessionId: "from-other-writer", projectPath: temporary, title: "Other" });
      return undefined;
    });
    const seen: number[] = [];
    await catalog.transact((entries, context) => {
      seen.push(entries.length);
      entries.push(catalogEntrySchema.parse({
        id: context.newId(), provider: "claude-code", nativeSessionId: "from-transact", projectPath: "/work/app", source: "discovered",
        native: { updatedAt: context.now }, missing: false, createdAt: context.now, updatedAt: context.now, archived: false,
      }));
      return { result: undefined, changed: true };
    });
    expect(seen).toEqual([1, 2]);
    expect((await catalog.list({ includeArchived: true })).map((entry) => entry.nativeSessionId).sort())
      .toEqual(["a", "from-other-writer", "from-transact"]);
  });

  it("transact with no change writes nothing and creates no directory or lock", async () => {
    expect(await catalog.transact(() => ({ result: 7, changed: false }))).toBe(7);
    await expect(fs.stat(path.dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
    const text = await writeRaw({ version: 1, entries: [v1Entry(ID, "a")] });
    await catalog.transact(() => ({ result: 0, changed: false }));
    expect(await fs.readFile(file, "utf8")).toBe(text);
    await expect(fs.stat(`${file}.lock`)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("transact refuses to write while another writer holds the lock", async () => {
    await writeRaw({ version: 2, entries: [] });
    await fs.writeFile(`${file}.lock`, "owned by another writer", { mode: 0o600 });
    await expect(catalog.transact(() => ({ result: 0, changed: true }))).rejects.toThrow("Catalog is locked");
    expect(await fs.readFile(`${file}.lock`, "utf8")).toBe("owned by another writer");
  });

  it("transact rejects a change that would make the catalog invalid and keeps the file", async () => {
    const text = await writeRaw({ version: 2, entries: [discovered(ID, "a", { updatedAt: INITIAL_TIME })] });
    await expect(catalog.transact((entries) => {
      entries[0]!.native = { updatedAt: "not a date" };
      return { result: 0, changed: true };
    })).rejects.toThrow();
    expect(await fs.readFile(file, "utf8")).toBe(text);
    expect(await fs.readdir(path.dirname(file))).toEqual(["catalog.json"]);
  });
});

describe("isNativeId", () => {
  const VALID: Record<(typeof providerSchema.options)[number], string[]> = {
    "claude-code": ["0f6c1d3e-8a2b-4c5d-9e7f-1a2b3c4d5e6f", "0F6C1D3E-8A2B-4C5D-9E7F-1A2B3C4D5E6F"],
    codex: ["019a1b2c-3d4e-7f00-8a00-0123456789ab", "00000000-0000-4000-8000-000000000001"],
    opencode: ["ses_de637c6f4ffehpeMi4sI54ZC4O", "ses_abc123", `ses_${"a".repeat(100)}`],
  };
  const UUID = VALID["claude-code"][0] ?? "";
  const SES = VALID.opencode[0] ?? "";
  /** Each refused input class, built on a valid ID of the provider so only the one defect differs. */
  const refused = (valid: string): [string, unknown][] => [
    ["a space", `${valid.slice(0, 6)} ${valid.slice(7)}`],
    ["a slash", `${valid.slice(0, 6)}/${valid.slice(7)}`],
    ["a dot-dot", `${valid.slice(0, 6)}..${valid.slice(8)}`],
    ["a command substitution", `${valid.slice(0, 6)}$(x)`],
    ["a semicolon", `${valid};`],
    ["a backtick", `${valid}\``],
    ["a leading dash", `-${valid}`],
    ["a surrounding space", ` ${valid}`],
    ["a newline", `${valid}\n`],
    ["an empty string", ""],
    ["a very long value", `${valid}${"a".repeat(600)}`],
    ["not a string", 42],
    ["absent", undefined],
  ];

  for (const provider of providerSchema.options) {
    it.each(VALID[provider])(`takes the ${provider} ID %s`, (id) => {
      expect(isNativeId(provider, id)).toBe(true);
    });
    const sample = provider === "opencode" ? SES : UUID;
    it.each(refused(sample))(`refuses a ${provider} ID with %s`, (_name, id) => {
      expect(isNativeId(provider, id)).toBe(false);
    });
  }

  it("refuses an ID of another provider's shape, and the bare OpenCode prefix", () => {
    expect(isNativeId("opencode", UUID)).toBe(false);
    expect(isNativeId("claude-code", SES)).toBe(false);
    expect(isNativeId("codex", SES)).toBe(false);
    expect(isNativeId("opencode", "ses_")).toBe(false);
    expect(isNativeId("opencode", "ses_a_b")).toBe(false);
    expect(isNativeId("opencode", `ses_${"a".repeat(101)}`)).toBe(false);
    expect(isNativeId("claude-code", "0f6c1d3e8a2b4c5d9e7f1a2b3c4d5e6f")).toBe(false);
  });

  it("gives parseValue a message that never carries the value", () => {
    const result = nativeIdFor("codex").safeParse("a b;$(x)");
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues.map((issue) => issue.message))).not.toContain("$(x)");
  });
});
