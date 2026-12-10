import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness, NOW, discovered, fakeLister } from "../../test/cli-harness.js";
import { fakeId } from "../../test/native-ids.js";

const KNOWN_ID = "00000000-0000-4000-8000-0000000000a1";
const OTHER_ID = "00000000-0000-4000-8000-0000000000a2";
const FOREIGN_ID = "00000000-0000-4000-8000-0000000000f1";
const TIME = "2026-11-11T12:00:00.000Z";
/** A value only the newer version wrote: never printed, always still on disk after a write. */
const SECRET = "newer-version-sentinel";

const known = (id: string, label: string, source = "discovered") => ({
  id, provider: "claude-code", nativeSessionId: fakeId(label), projectPath: "/work/app", source,
  native: { updatedAt: TIME }, missing: false, firstSeenAt: TIME, createdAt: TIME, updatedAt: TIME, archived: false,
});
const FOREIGN = { id: FOREIGN_ID, provider: "gemini", nativeSessionId: "gem-1", projectPath: "/work/app", source: "discovered", note: SECRET };

/** A catalog a newer version wrote: a higher version, unknown keys on the top level, an entry, and its native fields, and an unknown provider's entry. */
const NEWER = {
  version: 3,
  profile: SECRET,
  entries: [
    { ...known(KNOWN_ID, "a"), pinned: SECRET, native: { updatedAt: TIME, model: SECRET } },
    FOREIGN,
    known(OTHER_ID, "b", "manual"),
  ],
};

type Stored = { version: number; profile?: unknown; entries: ({ id: string } & Record<string, unknown>)[] };

describe("CLI commands over a catalog written by a newer version", () => {
  const harness = new CliHarness();
  beforeEach(async () => {
    await harness.setup();
    await fs.mkdir(path.dirname(harness.catalogFile), { recursive: true });
    await fs.writeFile(harness.catalogFile, JSON.stringify(NEWER, null, 2));
  });
  afterEach(async () => { await harness.teardown(); });

  const stored = async (): Promise<Stored> => (await harness.readJson(harness.catalogFile)) as Stored;

  /** The unknown data is still on disk as the newer version wrote it, around whatever the command changed. */
  async function expectUnknownKept(): Promise<Stored> {
    const data = await stored();
    expect(data.version).toBe(3);
    expect(data.profile).toBe(SECRET);
    expect(data.entries.find((entry) => entry.id === FOREIGN_ID)).toEqual(FOREIGN);
    return data;
  }

  it("lists and shows only what this version knows, in text and JSON, and never an unknown value", async () => {
    for (const args of [["list", "--no-sync", "--all"], ["list", "--no-sync", "--json"], ["show", KNOWN_ID], ["show", KNOWN_ID, "--json"]]) {
      const out = await harness.run(args);
      expect(out, args.join(" ")).toContain(KNOWN_ID);
      for (const hidden of [SECRET, FOREIGN_ID, "gemini", "pinned", "profile"]) expect(out, `${args.join(" ")}: ${hidden}`).not.toContain(hidden);
    }
    const listed = JSON.parse(await harness.run(["list", "--no-sync", "--json"])) as { id: string }[];
    expect(listed.map((entry) => entry.id).sort()).toEqual([KNOWN_ID, OTHER_ID]);
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(JSON.stringify(NEWER, null, 2));
  });

  it("says not found for an unknown provider's entry, with the existing text, and changes nothing", async () => {
    const before = await fs.readFile(harness.catalogFile, "utf8");
    for (const args of [["show", FOREIGN_ID], ["rename", FOREIGN_ID, "Mine"], ["archive", FOREIGN_ID], ["unarchive", FOREIGN_ID], ["remove", FOREIGN_ID]]) {
      await expect(harness.run(args), args[0]).rejects.toThrow(`Catalog entry not found: ${FOREIGN_ID}`);
    }
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("keeps the unknown data through a sync that adds, updates, and marks missing, and never marks the unknown provider's entry", async () => {
    await harness.enable(["claude-code"]);
    const { lister } = fakeLister([
      discovered(fakeId("a"), { nativeUpdatedAt: NOW }),
      discovered(fakeId("new"), { projectPath: harness.project }),
    ]);
    const out = await harness.run(["sync"], { listers: [lister] });
    expect(out).not.toContain(SECRET);
    const data = await expectUnknownKept();
    expect(data.entries.map((entry) => entry.id).slice(0, 3)).toEqual([KNOWN_ID, FOREIGN_ID, OTHER_ID]);
    expect(data.entries[3]).toMatchObject({ nativeSessionId: fakeId("new"), source: "discovered" });
    expect(data.entries[0]).toMatchObject({ pinned: SECRET, native: { updatedAt: NOW, model: SECRET } });
    expect(data.entries[2]).toMatchObject({ missing: true });
  });

  it("keeps the unknown data through add, rename, archive, unarchive, and remove; remove takes the entry's own unknown keys with it", async () => {
    await harness.run(["add", "--provider", "codex", "--session-id", fakeId("added", "codex"), "--project", ".", "--title", "Added"]);
    await harness.run(["rename", KNOWN_ID, "Mine"]);
    await harness.run(["archive", KNOWN_ID]);
    let data = await expectUnknownKept();
    expect(data.entries[0]).toMatchObject({ title: "Mine", archived: true, pinned: SECRET, native: { model: SECRET } });
    await harness.run(["unarchive", KNOWN_ID]);
    expect((await expectUnknownKept()).entries[0]).toMatchObject({ archived: false, pinned: SECRET });
    await harness.run(["remove", KNOWN_ID]);
    data = await expectUnknownKept();
    expect(data.entries.map((entry) => entry.id)).toEqual([FOREIGN_ID, OTHER_ID, "00000000-0000-4000-8000-000000000001"]);
    expect(JSON.stringify(data.entries)).not.toContain("pinned");
  });

  it("purges only that CLI's discovered entries, never an unknown provider's", async () => {
    expect(await harness.run(["config", "cli", "claude-code", "off", "--purge"])).toBe("claude-code: off\nPurged 1 discovered catalog entry.\n");
    const data = await expectUnknownKept();
    expect(data.entries.map((entry) => entry.id)).toEqual([FOREIGN_ID, OTHER_ID]);
  });
});
