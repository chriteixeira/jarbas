import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder } from "../../test/backup-fixtures.js";
import type { ListFolder } from "./folder-names.js";

// test/setup.ts replaces the module so that no other test can list a real folder. This file loads the real one, and only ever lists folders it
// makes itself in a temporary folder.
const load = async (): Promise<ListFolder> => (await vi.importActual<typeof import("./folder-names.js")>("./folder-names.js")).listFolder;

describe("listFolder", () => {
  const folder = new BackupFolder();
  let list: ListFolder;
  beforeEach(async () => {
    await folder.setup();
    list = await load();
  });
  afterEach(async () => { await folder.teardown(); });

  it("lists names with whether each is a real folder: a file and a link to a folder are not, a hidden name is listed", async () => {
    await folder.folder("app", 0o755);
    await folder.folder(".hidden", 0o755);
    await folder.write("notes.txt", "never read");
    await folder.link(path.join(folder.home, "app"), "linked");
    const entries = await list(folder.home);
    expect([...(entries ?? [])].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: ".hidden", folder: true }, { name: "app", folder: true }, { name: "linked", folder: false }, { name: "notes.txt", folder: false },
    ]);
  });

  it("answers undefined for a folder that is missing, a file, or one it may not list, and never throws", async () => {
    await folder.write("plain", "x");
    await folder.folder("locked", 0o000);
    try {
      expect(await list(path.join(folder.home, "missing"))).toBeUndefined();
      expect(await list(path.join(folder.home, "plain"))).toBeUndefined();
      if (process.getuid?.() !== 0) expect(await list(path.join(folder.home, "locked"))).toBeUndefined();
    } finally {
      await fs.chmod(path.join(folder.home, "locked"), 0o755);
    }
  });
});
