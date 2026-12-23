import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupFolder } from "../../test/backup-fixtures.js";
import { FIND_LIMITS, FIND_SKIPPED, findFolders, folderNamesIn } from "./find-folders.js";
import type { FolderEntry, ListFolder } from "./folder-names.js";

const load = async (): Promise<ListFolder> => (await vi.importActual<typeof import("./folder-names.js")>("./folder-names.js")).listFolder;
const signal = (): AbortSignal => new AbortController().signal;

describe("findFolders, over a real folder tree", () => {
  const folder = new BackupFolder();
  let list: ListFolder;
  /** The real listing, counted, so a test can see what was listed. */
  let listed: string[];
  let counted: ListFolder;
  beforeEach(async () => {
    await folder.setup();
    list = await load();
    listed = [];
    counted = async (at) => { listed.push(path.relative(folder.home, at)); return list(at); };
  });
  afterEach(async () => { await folder.teardown(); });

  const mkdir = (relative: string): Promise<void> => folder.folder(relative, 0o755);
  const at = (relative: string): string => path.join(folder.home, ...relative.split("/"));
  const find = (names: string[]) => findFolders({ home: folder.home, names, signal: signal(), list: counted });

  it("finds every folder with a wanted name, by exact name, shallow ones first, and nothing for a name it does not find", async () => {
    await mkdir("Projects/personal/bga");
    await mkdir("bga");
    await mkdir("work/bga-old");
    await mkdir("work/BGA");
    const found = await find(["bga", "vault"]);
    expect(found.get("bga")).toEqual([at("bga"), at("Projects/personal/bga")]);
    expect(found.has("vault")).toBe(false);
  });

  it("goes four levels below home (a folder in home is level 1): a match at level 4 is found, at level 5 not, and level 4 is never listed", async () => {
    await mkdir("a/b/c/app");
    await mkdir("a/b/c/d/app");
    const found = await find(["app"]);
    expect(found.get("app")).toEqual([at("a/b/c/app")]);
    expect(listed).not.toContain("a/b/c/app");
    expect(listed).not.toContain("a/b/c/d");
    expect(FIND_LIMITS.depth).toBe(4);
  });

  it("skips hidden folders and every skipped name, at every level, neither listing nor matching them", async () => {
    await mkdir(".config/app");
    await mkdir("code/.cache/app");
    await mkdir("code/.app");
    for (const name of FIND_SKIPPED) await mkdir(`${name}/app`);
    await mkdir("code/node_modules/app");
    await mkdir("code/Documents");
    const found = await find(["app", ".app", "Documents", "node_modules"]);
    expect(found.size).toBe(0);
    for (const name of [".config", "code/.cache", "code/node_modules", "code/Documents", ...FIND_SKIPPED]) expect(listed, name).not.toContain(name);
  });

  it("does not go below a folder that holds a `.git` entry, folder or file, and still matches the project's own name", async () => {
    await mkdir("code/app/.git");
    await mkdir("code/app/packages/app");
    await mkdir("code/lib");
    await folder.write("code/lib/.git", "gitdir: elsewhere\n");
    await mkdir("code/lib/app");
    const found = await find(["app"]);
    expect(found.get("app")).toEqual([at("code/app")]);
    expect(listed).not.toContain("code/app/packages");
  });

  it("lists home even when home itself holds a `.git` entry", async () => {
    await mkdir(".git");
    await mkdir("code/app");
    expect((await find(["app"])).get("app")).toEqual([at("code/app")]);
  });

  it("never follows a link: a linked folder is neither matched nor listed", async () => {
    await mkdir("elsewhere/inside/app");
    await folder.link(at("elsewhere/inside"), "linked");
    await folder.link(at("elsewhere/inside/app"), "code/app");
    const found = await find(["app", "linked"]);
    expect(found.get("app")).toEqual([at("elsewhere/inside/app")]);
    expect(found.has("linked")).toBe(false);
    expect(listed).not.toContain("linked");
  });

  it("passes over a folder it may not list, silently, and goes on with the others", async () => {
    await mkdir("locked/app");
    await mkdir("open/app");
    await fs.chmod(at("locked"), 0o000);
    try {
      const found = await find(["app"]);
      expect(found.get("app")).toEqual(process.getuid?.() === 0 ? [at("locked/app"), at("open/app")] : [at("open/app")]);
    } finally {
      await fs.chmod(at("locked"), 0o755);
    }
  });

  it("reads nothing but folder names: no file is opened", async () => {
    await mkdir("code/app");
    await folder.write("code/notes.txt", "never read");
    const open = vi.spyOn(fs, "open");
    const readFile = vi.spyOn(fs, "readFile");
    try {
      await find(["app"]);
      expect(open).not.toHaveBeenCalled();
      expect(readFile).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      readFile.mockRestore();
    }
  });
});

describe("findFolders, its caps and its stop", () => {
  /** A fake tree: each folder holds `wide` folders named `f0`, `f1`... and one named `app`. */
  const wideTree = (wide: number): { list: ListFolder; listed: string[] } => {
    const listed: string[] = [];
    const list: ListFolder = async (folder) => {
      listed.push(folder);
      const entries: FolderEntry[] = Array.from({ length: wide }, (_, index) => ({ name: `f${index}`, folder: true }));
      return [...entries, { name: "app", folder: true }];
    };
    return { list, listed };
  };

  it("stops after the fixed number of folders listed, and a cap reached is not an error: it answers what it found", async () => {
    const tree = wideTree(3);
    const found = await findFolders({ home: "/h", names: ["app"], signal: signal(), list: tree.list, limits: { depth: 4, visits: 5, matches: 100 } });
    expect(tree.listed).toHaveLength(5);
    expect(found.get("app")?.length).toBeGreaterThan(0);
    expect(FIND_LIMITS.visits).toBe(20_000);
  });

  it("keeps at most the fixed number of folders per name, and stops once every name has them all", async () => {
    const tree = wideTree(2);
    const found = await findFolders({ home: "/h", names: ["app"], signal: signal(), list: tree.list, limits: { depth: 4, visits: 1000, matches: 3 } });
    expect(found.get("app")).toEqual(["/h/app", "/h/app/app", "/h/f0/app"]);
    expect(tree.listed).toHaveLength(3);
    expect(FIND_LIMITS.matches).toBe(20);
  });

  it("checks the signal before every listing, and an aborted search found nothing", async () => {
    const controller = new AbortController();
    const listed: string[] = [];
    const list: ListFolder = async (folder) => {
      listed.push(folder);
      if (listed.length === 2) controller.abort();
      return [{ name: "app", folder: true }, { name: "sub", folder: true }];
    };
    expect(await findFolders({ home: "/h", names: ["app"], signal: controller.signal, list })).toEqual(new Map());
    expect(listed).toHaveLength(2);
    const before = new AbortController();
    before.abort();
    const never = vi.fn<ListFolder>(async () => []);
    expect(await findFolders({ home: "/h", names: ["app"], signal: before.signal, list: never })).toEqual(new Map());
    expect(never).not.toHaveBeenCalled();
  });

  it("lists nothing when no name is wanted, or only names no folder can have", async () => {
    const never = vi.fn<ListFolder>(async () => []);
    expect(await findFolders({ home: "/h", names: ["", ".", ".."], signal: signal(), list: never })).toEqual(new Map());
    expect(never).not.toHaveBeenCalled();
  });

  it("never throws: a home that cannot be listed found nothing", async () => {
    expect(await findFolders({ home: "/h", names: ["app"], signal: signal(), list: async () => undefined })).toEqual(new Map());
  });
});

describe("folderNamesIn", () => {
  it("gives the real folders of one folder in code unit order, hidden ones included, and nothing when it cannot be listed", async () => {
    const list: ListFolder = async () => [{ name: "b", folder: true }, { name: ".h", folder: true }, { name: "a.txt", folder: false }, { name: "A", folder: true }];
    expect(await folderNamesIn(list, "/p")).toEqual([".h", "A", "b"]);
    expect(await folderNamesIn(async () => undefined, "/p")).toEqual([]);
  });
});
