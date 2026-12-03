import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillFiles } from "./skills-read.js";

// Every way of reading a file is replaced, for the module under test and for everything it imports, by a function that records the call and
// throws. The real skill file access is then run over a real temporary folder: if anyone adds a read to it, this test fails.
const reads = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const forbidden = (name: string) => (): never => { reads.calls.push(name); throw new Error(`skills-files read a file: ${name}`); };
  const guarded = { ...actual, open: forbidden("open"), readFile: forbidden("readFile") };
  return { ...guarded, default: guarded };
});

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const forbidden = (name: string) => (): never => { reads.calls.push(name); throw new Error(`skills-files read a file: ${name}`); };
  const guarded = { ...actual, createReadStream: forbidden("createReadStream"), readFileSync: forbidden("readFileSync"), openSync: forbidden("openSync") };
  return { ...guarded, default: guarded };
});

describe("realSkillFiles, no read", () => {
  let folder: string;
  let files: SkillFiles;
  beforeEach(async () => {
    const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    folder = await real.realpath(await real.mkdtemp(path.join(os.tmpdir(), "mirante-skill-noread-test-")));
    await real.mkdir(path.join(folder, "skill"));
    await real.writeFile(path.join(folder, "skill", "SKILL.md"), "body");
    files = (await vi.importActual<typeof import("./skills-files.js")>("./skills-files.js")).realSkillFiles;
    reads.calls.length = 0;
  });
  afterEach(async () => {
    const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    await real.rm(folder, { recursive: true, force: true });
  });

  it("lists and looks at the type of a skill folder and its SKILL.md without calling open, readFile, or createReadStream", async () => {
    expect(await files.list(folder)).toEqual({ state: "names", names: ["skill"] });
    expect(await files.list(path.join(folder, "skill"))).toEqual({ state: "names", names: ["SKILL.md"] });
    expect(await files.kind(path.join(folder, "skill", "SKILL.md"), true)).toBe("file");
    expect(await files.kind(path.join(folder, "skill", "SKILL.md"), false)).toBe("file");
    expect(reads.calls).toEqual([]);
  });

  it("can fail: the guards are in place, so a read added to the module would be recorded", async () => {
    const fs = await import("node:fs/promises");
    expect(() => fs.default.readFile("x")).toThrow("read a file");
    expect(reads.calls).toEqual(["readFile"]);
  });
});
