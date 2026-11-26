import { spawnSync } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawnSync: vi.fn() }));

const CLAUDE = "/opt/mirante-test/bin/claude";
const COMMAND = { command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/app" };

type SpawnResult = ReturnType<typeof spawnSync>;

function result(overrides: Partial<SpawnResult>): SpawnResult {
  return { pid: 1, output: [], stdout: "", stderr: "", status: 0, signal: null, ...overrides };
}

// test/setup.ts replaces this module for every other test; here the real one runs against a mocked spawnSync.
async function realSpawnNative(): Promise<typeof import("./spawn.js")["spawnNative"]> {
  return (await vi.importActual<typeof import("./spawn.js")>("./spawn.js")).spawnNative;
}

describe("spawnNative", () => {
  beforeEach(() => { vi.mocked(spawnSync).mockReset(); });

  it("runs the absolute command directly with an argument array, the project as cwd, and the inherited terminal, never through a shell", async () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: 0 }));
    const spawnNative = await realSpawnNative();
    expect(spawnNative(COMMAND)).toEqual({ status: 0, signal: null, failed: false });
    expect(vi.mocked(spawnSync)).toHaveBeenCalledExactlyOnceWith(CLAUDE, ["--resume", "abc"], { cwd: "/work/app", stdio: "inherit" });
    expect(JSON.stringify(vi.mocked(spawnSync).mock.calls)).not.toContain("shell");
    expect(JSON.stringify(vi.mocked(spawnSync).mock.calls)).not.toContain("env");
  });

  it("passes the command's own environment to the child when it has one, and only then", async () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: 0 }));
    const spawnNative = await realSpawnNative();
    const env = { HOME: "/home/me", PATH: "/opt/mirante-test/node/bin:/usr/bin" };
    spawnNative({ ...COMMAND, env });
    expect(vi.mocked(spawnSync)).toHaveBeenCalledExactlyOnceWith(CLAUDE, ["--resume", "abc"], { cwd: "/work/app", stdio: "inherit", env });
    vi.mocked(spawnSync).mockClear();
    spawnNative(COMMAND);
    expect(vi.mocked(spawnSync).mock.calls[0]?.[2]).not.toHaveProperty("env");
  });

  it("reports the exit code and the signal", async () => {
    const spawnNative = await realSpawnNative();
    vi.mocked(spawnSync).mockReturnValue(result({ status: 3 }));
    expect(spawnNative(COMMAND)).toEqual({ status: 3, signal: null, failed: false });
    vi.mocked(spawnSync).mockReturnValue(result({ status: null, signal: "SIGTERM" }));
    expect(spawnNative(COMMAND)).toEqual({ status: null, signal: "SIGTERM", failed: false });
  });

  it("reports a program that could not be started without its error text", async () => {
    vi.mocked(spawnSync).mockReturnValue(result({ status: null, error: new Error(`spawnSync ${CLAUDE} ENOENT`) }));
    const spawnNative = await realSpawnNative();
    expect(spawnNative(COMMAND)).toEqual({ status: null, signal: null, failed: true });
  });

  it.each(["claude", "./claude", "bin/claude", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const spawnNative = await realSpawnNative();
    expect(() => spawnNative({ ...COMMAND, command })).toThrow("absolute path");
    expect(vi.mocked(spawnSync)).not.toHaveBeenCalled();
  });
});
