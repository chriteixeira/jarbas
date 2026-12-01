import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadConfigFile } from "./config-file.js";

// test/setup.ts replaces the module so that no other test can open a real config file. This file loads the real one, and only ever
// opens files it makes itself in a temporary folder.
const load = async (): Promise<ReadConfigFile> => (await vi.importActual<typeof import("./config-file.js")>("./config-file.js")).readConfigFile;

describe("readConfigFile", () => {
  let folder: string;
  let read: ReadConfigFile;
  beforeEach(async () => {
    folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mirante-config-file-test-")));
    read = await load();
  });
  afterEach(async () => { await fs.rm(folder, { recursive: true, force: true }); });

  const file = (name: string): string => path.join(folder, name);

  it("returns the text of a regular file, also an empty one", async () => {
    await fs.writeFile(file("a.json"), '{"a":"é"}');
    await fs.writeFile(file("empty"), "");
    expect(await read(file("a.json"), 100)).toEqual({ state: "text", text: '{"a":"é"}' });
    expect(await read(file("empty"), 100)).toEqual({ state: "text", text: "" });
  });

  it("follows a symlink to a regular file, as a symlinked dotfile is normal", async () => {
    await fs.writeFile(file("real"), "text");
    await fs.symlink(file("real"), file("link"));
    expect(await read(file("link"), 100)).toEqual({ state: "text", text: "text" });
  });

  it("says `missing` for a file that does not exist and for a dangling symlink, and `unreadable` when a folder above is a file", async () => {
    await fs.symlink(file("nowhere"), file("dangling"));
    await fs.writeFile(file("plain"), "x");
    expect(await read(file("nope"), 100)).toEqual({ state: "missing" });
    expect(await read(file("dangling"), 100)).toEqual({ state: "missing" });
    expect((await read(path.join(file("plain"), "inner"), 100)).state).toBe("unreadable");
  });

  it("reads a file of exactly the cap and refuses one byte more", async () => {
    await fs.writeFile(file("exact"), "x".repeat(100));
    await fs.writeFile(file("over"), "x".repeat(101));
    expect((await read(file("exact"), 100)).state).toBe("text");
    expect(await read(file("over"), 100)).toEqual({ state: "unreadable" });
  });

  it("refuses what is not a regular file: a folder, and a pipe (which it does not wait for)", async () => {
    await fs.mkdir(file("folder"));
    execFileSync("mkfifo", [file("pipe")]);
    expect(await read(file("folder"), 100)).toEqual({ state: "unreadable" });
    expect(await read(file("pipe"), 100)).toEqual({ state: "unreadable" });
  });

  it("refuses text that is not valid UTF-8, and a file it may not read", async () => {
    await fs.writeFile(file("binary"), Buffer.from([0xff, 0xfe, 0x41]));
    await fs.writeFile(file("locked"), "x");
    await fs.chmod(file("locked"), 0o000);
    expect(await read(file("binary"), 100)).toEqual({ state: "unreadable" });
    if (process.getuid?.() !== 0) expect(await read(file("locked"), 100)).toEqual({ state: "unreadable" });
  });

  it("refuses a file that grew after its size was read, even when it is still under the cap: the text may be cut short", async () => {
    await fs.writeFile(file("grown"), "x".repeat(20));
    const open = fs.open.bind(fs);
    // The file reports 5 bytes at the stat, as if it had 5 bytes then and has 20 now.
    vi.spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args);
      const stat = handle.stat.bind(handle);
      handle.stat = (async () => Object.assign(await stat(), { size: 5 })) as typeof handle.stat;
      return handle;
    });
    expect(await read(file("grown"), 100)).toEqual({ state: "unreadable" });
    vi.restoreAllMocks();
    expect(await read(file("grown"), 100)).toEqual({ state: "text", text: "x".repeat(20) });
  });

  it("changes nothing: the file keeps its content and its modification time", async () => {
    await fs.writeFile(file("keep"), "same");
    const before = await fs.stat(file("keep"));
    await read(file("keep"), 100);
    const after = await fs.stat(file("keep"));
    expect(await fs.readFile(file("keep"), "utf8")).toBe("same");
    expect([after.mtimeMs, after.size]).toEqual([before.mtimeMs, before.size]);
  });
});
