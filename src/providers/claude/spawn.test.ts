import { spawn } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const CLAUDE = "/opt/jarbas-test/bin/claude";
const HOME = "/opt/jarbas-test/home";
const ENV = { PATH: "/opt/jarbas-test/bin", CLAUDE_CODE_ENTRYPOINT: "sdk-ts" };

describe("spawnClaude", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); });

  it("runs the absolute command directly with an argument array, in the given home, with stderr not opened and never through a shell", async () => {
    const { spawnClaude } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const child = spawnClaude(CLAUDE, ["--output-format", "stream-json"], HOME, ENV);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(CLAUDE, ["--output-format", "stream-json"], { stdio: ["pipe", "pipe", "ignore"], cwd: HOME, env: ENV, windowsHide: true });
    expect(vi.mocked(spawn).mock.calls[0]?.[2]?.cwd).not.toBe(process.cwd());
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
  });

  it.each(["claude", "./claude", "bin/claude", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnClaude } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnClaude(command, [], HOME, ENV)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });

  it.each(["", ".", "home"])("refuses the non-absolute working directory %j and starts nothing", async (cwd) => {
    const { spawnClaude } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnClaude(CLAUDE, [], cwd, ENV)).toThrow("absolute working directory");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
