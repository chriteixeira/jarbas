import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillFiles } from "./skills-read.js";

// test/setup.ts replaces the module so that no other test can list a real folder. This file loads the real one, and only ever looks at
// folders it makes itself in a temporary folder.
const load = async (): Promise<SkillFiles> => (await vi.importActual<typeof import("./skills-files.js")>("./skills-files.js")).realSkillFiles;

describe("realSkillFiles", () => {
  let folder: string;
  let files: SkillFiles;
  beforeEach(async () => {
    folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-skill-files-test-")));
    files = await load();
  });
  afterEach(async () => { await fs.rm(folder, { recursive: true, force: true }); });

  const at = (...parts: string[]): string => path.join(folder, ...parts);

  it("has a listing and a type check and nothing else: no function reads a file", () => {
    expect(Object.keys(files).sort()).toEqual(["kind", "list"]);
  });

  it("lists the names in a folder, hidden ones included, and says `missing` for a folder that is not there or is a file", async () => {
    await fs.mkdir(at("skills"));
    await fs.writeFile(at("skills", ".hidden"), "");
    await fs.mkdir(at("skills", "pdf"));
    await fs.writeFile(at("plain"), "x");
    const listing = await files.list(at("skills"));
    expect(listing.state === "names" ? [...listing.names].sort() : listing).toEqual([".hidden", "pdf"]);
    expect(await files.list(at("nope"))).toEqual({ state: "missing" });
    expect(await files.list(at("plain"))).toEqual({ state: "missing" });
  });

  it("says `unreadable` for a folder it may not list, and carries no error text", async () => {
    await fs.mkdir(at("locked"));
    await fs.chmod(at("locked"), 0o000);
    try {
      const outcome = await files.list(at("locked"));
      // A user that can list anything (root) sees the folder: only the fixed shapes are allowed either way.
      expect(["unreadable", "names"]).toContain(outcome.state);
      expect(JSON.stringify(outcome)).not.toContain(folder);
    } finally {
      await fs.chmod(at("locked"), 0o700);
    }
  });

  it("tells a folder, a file, a link, and anything else apart, following a link only when asked to", async () => {
    await fs.mkdir(at("dir"));
    await fs.writeFile(at("file"), "x");
    await fs.symlink(at("dir"), at("link-dir"));
    await fs.symlink(at("file"), at("link-file"));
    await fs.symlink(at("nowhere"), at("broken"));
    expect(await files.kind(at("dir"), false)).toBe("dir");
    expect(await files.kind(at("file"), false)).toBe("file");
    expect(await files.kind(at("link-dir"), false)).toBe("link");
    expect(await files.kind(at("link-dir"), true)).toBe("dir");
    expect(await files.kind(at("link-file"), true)).toBe("file");
    expect(await files.kind(at("broken"), false)).toBe("link");
    expect(await files.kind(at("broken"), true)).toBe("missing");
    expect(await files.kind(at("nope"), true)).toBe("missing");
    expect(await files.kind(at("file", "inner"), true)).toBe("missing");
  });

  it("never opens a skill file: a SKILL.md that cannot be read is still listed and recognised by its type", async () => {
    await fs.mkdir(at("skill"));
    await fs.writeFile(at("skill", "SKILL.md"), "secret body");
    await fs.chmod(at("skill", "SKILL.md"), 0o000);
    try {
      expect(await files.kind(at("skill", "SKILL.md"), true)).toBe("file");
      expect(await files.kind(at("skill", "SKILL.md"), false)).toBe("file");
      const listing = await files.list(at("skill"));
      expect(listing).toEqual({ state: "names", names: ["SKILL.md"] });
    } finally {
      await fs.chmod(at("skill", "SKILL.md"), 0o600);
    }
  });
});
