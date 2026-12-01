import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const PROGRAM = "/opt/mirante-test/bin/claude";
const HOME = "/opt/mirante-test/home";

describe("spawnVersion", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); vi.stubEnv("HOME", HOME); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("runs the absolute command with exactly --version, as an argument array, stdin closed, never through a shell", async () => {
    const { spawnVersion } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const child = spawnVersion(PROGRAM);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(PROGRAM, ["--version"], { stdio: ["ignore", "pipe", "pipe"], cwd: HOME });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
  });

  it("starts in the home directory, not in the directory Mirante runs from, and leaves the environment alone", async () => {
    const { spawnVersion } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    spawnVersion(PROGRAM);
    const options = vi.mocked(spawn).mock.calls[0]?.[2];
    expect(options).toMatchObject({ cwd: HOME });
    expect(options?.cwd).not.toBe(process.cwd());
    expect(options).not.toHaveProperty("env");
  });

  it.each(["claude", "./claude", "bin/claude", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnVersion } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnVersion(command)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
