import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SessionCatalog } from "./catalog.js";
import type { CatalogEntry } from "./catalog.js";

const KNOWN_ID = "00000000-0000-4000-8000-0000000000a1";
const OTHER_ID = "00000000-0000-4000-8000-0000000000a2";
const FOREIGN_ID = "00000000-0000-4000-8000-0000000000f1";
const NEW_ID = "00000000-0000-4000-8000-0000000000b1";
const TIME = "2026-11-11T12:00:00.000Z";
const LATER = "2026-11-12T12:00:00.000Z";
/** A value only the newer version wrote. It must never reach what this version returns. */
const SECRET = "newer-version-sentinel";

const known = (id: string, session: string): CatalogEntry => ({
  id, provider: "claude-code", nativeSessionId: session, projectPath: "/work/app", source: "discovered",
  native: { updatedAt: TIME, title: "Native" }, missing: false, firstSeenAt: TIME, createdAt: TIME, updatedAt: TIME, archived: false,
});

/** An entry of a provider this version does not know. Nothing about it is checked, so even an odd shape is kept as it is. */
const FOREIGN = { id: FOREIGN_ID, provider: "gemini", nativeSessionId: "gem 1", projectPath: "relative", source: "discovered", score: [1, { deep: SECRET }] };

/** A catalog a newer version wrote: a higher version, a top-level key, an entry key, a native key, and an unknown provider's entry in the middle. */
const NEWER = {
  version: 3,
  profile: { name: SECRET },
  entries: [
    { ...known(KNOWN_ID, "a"), pinned: SECRET, native: { ...known(KNOWN_ID, "a").native, model: SECRET } },
    FOREIGN,
    { ...known(OTHER_ID, "b"), color: "blue" },
  ],
};

describe("SessionCatalog with a catalog written by a newer version", () => {
  let temporary: string;
  let file: string;
  let catalog: SessionCatalog;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-catalog-newer-")));
    file = path.join(temporary, "data", "catalog.json");
    await fs.mkdir(path.dirname(file));
    catalog = new SessionCatalog(file, { newId: () => NEW_ID, now: () => new Date(LATER) });
  });

  afterEach(async () => {
    await fs.rm(temporary, { recursive: true, force: true });
  });

  async function write(content: unknown): Promise<void> {
    await fs.writeFile(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }

  async function stored(): Promise<{ version: number; entries: Record<string, unknown>[] } & Record<string, unknown>> {
    return JSON.parse(await fs.readFile(file, "utf8")) as { version: number; entries: Record<string, unknown>[] };
  }

  it("reads the known parts and ignores an unknown key at any level, an unknown provider's entry, and a higher version", async () => {
    const plain = { version: 2, entries: [known(KNOWN_ID, "a")] };
    const cases: [string, unknown][] = [
      ["unknown top-level key", { ...plain, profile: SECRET }],
      ["unknown entry key", { ...plain, entries: [{ ...known(KNOWN_ID, "a"), pinned: SECRET }] }],
      ["unknown native key", { ...plain, entries: [{ ...known(KNOWN_ID, "a"), native: { updatedAt: TIME, title: "Native", model: SECRET } }] }],
      ["unknown provider entry", { ...plain, entries: [FOREIGN, known(KNOWN_ID, "a")] }],
      ["higher version", { ...plain, version: 7 }],
    ];
    for (const [name, content] of cases) {
      await write(content);
      expect(await catalog.list({ includeArchived: true }), name).toEqual([known(KNOWN_ID, "a")]);
      expect(await catalog.show(KNOWN_ID), name).toEqual(known(KNOWN_ID, "a"));
      expect(JSON.stringify(await catalog.list()), name).not.toContain(SECRET);
    }
  });

  it("does not count, search, or filter in an unknown provider's entry", async () => {
    await write(NEWER);
    expect((await catalog.list({ includeArchived: true })).map((entry) => entry.id)).toEqual([KNOWN_ID, OTHER_ID]);
    expect(await catalog.list({ search: "gem" })).toEqual([]);
  });

  it("treats an unknown provider's entry as not found for show, rename, archive, and remove, and leaves the file as it was", async () => {
    await write(NEWER);
    const before = await fs.readFile(file, "utf8");
    await expect(catalog.show(FOREIGN_ID)).rejects.toThrow("Catalog entry not found");
    await expect(catalog.rename(FOREIGN_ID, "Mine")).rejects.toThrow("Catalog entry not found");
    await expect(catalog.setArchived(FOREIGN_ID, true)).rejects.toThrow("Catalog entry not found");
    await expect(catalog.remove(FOREIGN_ID)).rejects.toThrow("Catalog entry not found");
    expect(await fs.readFile(file, "utf8")).toBe(before);
  });

  /** What the newer file should hold after a write that changed the entry `KNOWN_ID` to `changed`. */
  function expectedAfter(changed: Partial<CatalogEntry>): unknown {
    return { ...NEWER, entries: [{ ...NEWER.entries[0], ...changed }, FOREIGN, NEWER.entries[2]] };
  }

  it.each([
    ["rename", (store: SessionCatalog) => store.rename(KNOWN_ID, "Mine"), { title: "Mine", updatedAt: LATER }],
    ["archive", (store: SessionCatalog) => store.setArchived(KNOWN_ID, true), { archived: true, updatedAt: LATER }],
    ["a transaction (the sync and the missing mark)", (store: SessionCatalog) => store.transact((entries) => {
      entries[0]!.missing = true;
      entries[0]!.native = { updatedAt: LATER };
      return { result: undefined, changed: true };
    }), { missing: true, native: { updatedAt: LATER, model: SECRET } }],
  ] as const)("keeps everything it does not know, in place, and the version through %s", async (_name, change, changed) => {
    await write(NEWER);
    await change(catalog);
    expect(await stored()).toEqual(expectedAfter(changed));
  });

  it("keeps unarchive, add, remove, and the purge of discovered entries from touching what it does not know", async () => {
    await write({ ...NEWER, entries: NEWER.entries.map((entry) => ({ ...entry, archived: true })) });
    await catalog.setArchived(KNOWN_ID, false);
    await catalog.add({ provider: "codex", nativeSessionId: "manual", projectPath: temporary, title: "Added" });
    let data = await stored();
    expect(data.entries.map((entry) => entry.id)).toEqual([KNOWN_ID, FOREIGN_ID, OTHER_ID, NEW_ID]);
    expect(data.entries[0]).toMatchObject({ archived: false, pinned: SECRET, native: { model: SECRET } });
    expect(data.entries[1]).toEqual({ ...FOREIGN, archived: true });
    await catalog.remove(KNOWN_ID);
    data = await stored();
    expect(data.entries.map((entry) => entry.id)).toEqual([FOREIGN_ID, OTHER_ID, NEW_ID]);
    expect(JSON.stringify(data.entries)).not.toContain("pinned");
    expect(await catalog.removeDiscovered(["claude-code", "codex", "opencode"])).toBe(1);
    data = await stored();
    expect(data).toEqual({ version: 3, profile: NEWER.profile, entries: [{ ...FOREIGN, archived: true }, data.entries[1]] });
    expect(data.entries[1]).toMatchObject({ id: NEW_ID, source: "manual" });
  });

  it("still refuses a known entry with a wrong type, whatever else the file holds, and leaves the bytes unchanged", async () => {
    const content = JSON.stringify({ ...NEWER, entries: [...NEWER.entries, { ...known(NEW_ID, "c"), missing: "no" }] });
    await write(content);
    await expect(catalog.list()).rejects.toThrow("invalid or unsupported catalog; file left unchanged");
    await expect(catalog.rename(KNOWN_ID, "Mine")).rejects.toThrow("invalid or unsupported");
    expect(await fs.readFile(file, "utf8")).toBe(content);
  });

  it("keeps `__proto__` and `constructor` keys as plain keys at the top level, on an entry, and in an unknown provider's entry", async () => {
    const entry = JSON.stringify(known(KNOWN_ID, "a")).slice(1);
    await write(`{"__proto__":{"polluted":true},"constructor":"top","version":2,"entries":[`
      + `{"__proto__":{"polluted":true},"constructor":{"prototype":1},${entry},`
      + `{"__proto__":{"polluted":true},"id":"${FOREIGN_ID}","provider":"gemini"}]}`);
    const [read] = await catalog.list();
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
    expect(read).toEqual(known(KNOWN_ID, "a"));
    await catalog.rename(KNOWN_ID, "Mine");
    const text = await fs.readFile(file, "utf8");
    expect(text.match(/"__proto__"/g)).toHaveLength(3);
    const data = JSON.parse(text) as Record<string, unknown> & { entries: Record<string, unknown>[] };
    expect(Object.hasOwn(data, "__proto__") && Object.hasOwn(data.entries[0]!, "__proto__") && Object.hasOwn(data.entries[1]!, "__proto__")).toBe(true);
    expect(data.constructor).toBe("top");
    expect(data.entries[0]!.constructor).toEqual({ prototype: 1 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
