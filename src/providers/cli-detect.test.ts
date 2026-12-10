import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectCli, detectWithTimeout, resolveInstallMethod } from "./cli-detect.js";
import type { CliDetection } from "./types.js";

const CLAUDE = "/opt/jarbas-test/bin/claude";

describe("detectCli", () => {
  let temporary: string;
  let bin: string;
  let other: string;

  beforeEach(async () => {
    temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "jarbas-detect-test-")));
    bin = path.join(temporary, "bin");
    other = path.join(temporary, "other");
    await Promise.all([fs.mkdir(bin), fs.mkdir(other)]);
  });
  afterEach(async () => { await fs.rm(temporary, { recursive: true, force: true }); });

  const env = (...directories: string[]): NodeJS.ProcessEnv => ({ PATH: directories.join(path.delimiter) });
  const install = async (directory: string, name: string, mode: number): Promise<void> => { await fs.writeFile(path.join(directory, name), "#!/bin/sh\n", { mode }); await fs.chmod(path.join(directory, name), mode); };

  it("finds an executable file in a PATH directory", async () => {
    await install(bin, "codex", 0o755);
    expect(await detectCli("codex", { env: env(other, bin) })).toEqual({ cli: "found", path: path.join(bin, "codex") });
  });

  it("reports not-found when no PATH directory has it", async () => {
    await install(bin, "claude", 0o755);
    expect(await detectCli("codex", { env: env(other, bin) })).toEqual({ cli: "not-found" });
  });

  it("looks for the name it was given, so each provider finds its own program", async () => {
    await install(bin, "claude", 0o755);
    expect(await detectCli("claude", { env: env(bin) })).toEqual({ cli: "found", path: path.join(bin, "claude") });
    expect(await detectCli("codex", { env: env(bin) })).toEqual({ cli: "not-found" });
  });

  it("does not accept a file that is not executable", async () => {
    await install(bin, "codex", 0o644);
    expect(await detectCli("codex", { env: env(bin) })).toEqual({ cli: "not-found" });
  });

  it("does not accept a directory named like the program", async () => {
    await fs.mkdir(path.join(bin, "codex"), { mode: 0o755 });
    expect(await detectCli("codex", { env: env(bin) })).toEqual({ cli: "not-found" });
  });

  it("skips a non-executable match and keeps looking in later directories", async () => {
    await install(bin, "codex", 0o644);
    await install(other, "codex", 0o755);
    expect(await detectCli("codex", { env: env(bin, other) })).toEqual({ cli: "found", path: path.join(other, "codex") });
  });

  it.each([undefined, "", ":", "::"])("finds nothing, and searches nowhere, for PATH %j", async (value) => {
    const isExecutable = vi.fn(async () => true);
    expect(await detectCli("codex", { env: { PATH: value }, isExecutable })).toEqual({ cli: "not-found" });
    expect(isExecutable).not.toHaveBeenCalled();
  });

  it("skips empty and relative PATH entries instead of reading them as the current directory", async () => {
    const isExecutable = vi.fn(async (file: string) => file === path.join(bin, "codex"));
    const value = ["", ".", "..", "bin", "./bin", bin, ""].join(path.delimiter);
    expect(await detectCli("codex", { env: { PATH: value }, isExecutable })).toEqual({ cli: "found", path: path.join(bin, "codex") });
    expect(isExecutable.mock.calls.map(([file]) => file)).toEqual([path.join(bin, "codex")]);
  });

  it("never finds a program that only the current directory (or a relative path from it) holds", async () => {
    await install(bin, "codex", 0o755);
    const original = process.cwd();
    try {
      process.chdir(bin);
      for (const value of [".", "", ":", ".:", "./"]) expect(await detectCli("codex", { env: { PATH: value } })).toEqual({ cli: "not-found" });
      process.chdir(temporary);
      for (const value of ["bin", "./bin", "bin/"]) expect(await detectCli("codex", { env: { PATH: value } })).toEqual({ cli: "not-found" });
    } finally {
      process.chdir(original);
    }
  });

  it("returns an absolute path, normalised, for an absolute entry", async () => {
    await install(bin, "codex", 0o755);
    const detected = await detectCli("codex", { env: env(`${bin}${path.sep}..${path.sep}bin`) });
    expect(detected).toEqual({ cli: "found", path: path.join(bin, "codex") });
    expect(path.isAbsolute(detected.path ?? "")).toBe(true);
  });

  it.each(["", "../codex", "bin/codex", "/usr/bin/codex"])("never treats %j as a program name to search for", async (name) => {
    const isExecutable = vi.fn(async () => true);
    expect(await detectCli(name, { env: env(bin), isExecutable })).toEqual({ cli: "not-found" });
    expect(isExecutable).not.toHaveBeenCalled();
  });

  it("uses process.env when no environment is injected, and a miss carries no path", async () => {
    expect(await detectCli("jarbas-no-such-program-4f2a")).toEqual({ cli: "not-found" });
  });
});

describe("detectWithTimeout", () => {
  it("returns what the detection returns when it is in time", async () => {
    expect(await detectWithTimeout(async () => ({ cli: "found", path: CLAUDE }), 50)).toEqual({ cli: "found", path: CLAUDE });
  });

  it("counts a throw as not found", async () => {
    expect(await detectWithTimeout(async () => { throw new Error(`no ${CLAUDE}`); }, 50)).toEqual({ cli: "not-found" });
    expect(await detectWithTimeout(() => { throw new Error("sync"); }, 50)).toEqual({ cli: "not-found" });
  });

  it("counts a detection that takes longer than the timeout as not found", async () => {
    expect(await detectWithTimeout(() => new Promise<CliDetection>(() => undefined), 10)).toEqual({ cli: "not-found" });
  });
});

describe("resolveInstallMethod", () => {
  const REAL = "/Users/someone/.local/share/claude/versions/2.1.150";

  it("follows the links of the found program and returns only the label", async () => {
    const realpath = vi.fn(async () => REAL);
    const method = await resolveInstallMethod("claude-code", CLAUDE, 50, realpath);
    expect(method).toBe("native");
    expect(realpath).toHaveBeenCalledWith(CLAUDE);
  });

  it("is unknown when the lookup fails or takes longer than the timeout", async () => {
    expect(await resolveInstallMethod("claude-code", CLAUDE, 50, async () => { throw new Error(`ENOENT: realpath '${CLAUDE}'`); })).toBe("unknown");
    expect(await resolveInstallMethod("claude-code", CLAUDE, 10, () => new Promise<string>(() => undefined))).toBe("unknown");
  });
});
