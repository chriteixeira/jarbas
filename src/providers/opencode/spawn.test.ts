import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const OPENCODE = "/opt/mirante-test/bin/opencode";
const HOME = "/opt/mirante-test/home";

describe("spawnOpencode", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); vi.stubEnv("HOME", HOME); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("runs the absolute command directly with an argument array, stdin closed, never through a shell", async () => {
    const { spawnOpencode } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    const child = spawnOpencode(OPENCODE, ["--version"]);
    expect(child).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(OPENCODE, ["--version"], { stdio: ["ignore", "pipe", "pipe"], cwd: HOME });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    // Home directory, not the directory Mirante runs from, and the environment is left alone.
    const options = vi.mocked(spawn).mock.calls[0]?.[2];
    expect(options?.cwd).not.toBe(process.cwd());
    expect(options).not.toHaveProperty("env");
  });

  it.each(["opencode", "./opencode", "bin/opencode", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const { spawnOpencode } = await vi.importActual<typeof import("./spawn.js")>("./spawn.js");
    expect(() => spawnOpencode(command, ["--version"])).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
