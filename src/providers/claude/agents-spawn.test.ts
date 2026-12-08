import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const PROGRAM = "/opt/jarbas-test/bin/claude";
const HOME = "/opt/jarbas-test/home";

describe("spawnClaudeAgents", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); vi.stubEnv("HOME", HOME); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("runs the absolute command with exactly agents --json, as an argument array, stdin closed, never through a shell", async () => {
    const { spawnClaudeAgents } = await vi.importActual<typeof import("./agents-spawn.js")>("./agents-spawn.js");
    const child = spawnClaudeAgents(PROGRAM);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(PROGRAM, ["agents", "--json"], { stdio: ["ignore", "pipe", "pipe"], cwd: HOME });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    // Home directory, not the directory Jarbas runs from, and the environment is left alone.
    const options = vi.mocked(spawn).mock.calls[0]?.[2];
    expect(options?.cwd).not.toBe(process.cwd());
    expect(options).not.toHaveProperty("env");
  });

  it.each(["claude", "./claude", "bin/claude", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnClaudeAgents } = await vi.importActual<typeof import("./agents-spawn.js")>("./agents-spawn.js");
    expect(() => spawnClaudeAgents(command)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
