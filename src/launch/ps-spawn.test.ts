import { spawn } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn(() => ({ marker: "child" })) }));

const PS = "/opt/jarbas-test/bin/ps";

// test/setup.ts replaces this module for every other test; here the real one runs against a mocked spawn.
async function realSpawnPs(): Promise<typeof import("./ps-spawn.js")["spawnPs"]> {
  return (await vi.importActual<typeof import("./ps-spawn.js")>("./ps-spawn.js")).spawnPs;
}

describe("spawnPs", () => {
  beforeEach(() => { vi.mocked(spawn).mockClear(); });

  it("runs the absolute command with exactly -o tty= -p <pid>, as an argument array, stdin closed, never through a shell", async () => {
    const spawnPs = await realSpawnPs();
    expect(spawnPs(PS, 4242)).toEqual({ marker: "child" });
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(PS, ["-o", "tty=", "-p", "4242"], { stdio: ["ignore", "pipe", "pipe"] });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    expect(vi.mocked(spawn).mock.calls[0]?.[2]).not.toHaveProperty("env");
  });

  it.each(["ps", "./ps", "bin/ps", ""])("refuses the non-absolute command %j and starts nothing", async (command) => {
    const spawnPs = await realSpawnPs();
    expect(() => spawnPs(command, 4242)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])("refuses the process ID %d and starts nothing", async (pid) => {
    const spawnPs = await realSpawnPs();
    expect(() => spawnPs(PS, pid)).toThrow("positive process ID");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
