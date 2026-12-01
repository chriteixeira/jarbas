import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const OSASCRIPT = "/usr/bin/osascript";
const ARGV = [OSASCRIPT, "-e", "on run argv", "-e", "end run", "tab", "/opt/mirante-test/node /opt/mirante-test/mirante.js open-native 7b7d"];

class FakeChild extends EventEmitter {
  kill = vi.fn(() => true);
}

// test/setup.ts replaces this module for every other test; here the real one runs against a mocked spawn,
// so no osascript starts and no Apple Event is sent.
async function realSpawnOsascript(): Promise<typeof import("./osascript-spawn.js")["spawnOsascript"]> {
  return (await vi.importActual<typeof import("./osascript-spawn.js")>("./osascript-spawn.js")).spawnOsascript;
}

function start() {
  const child = new FakeChild();
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
  return child;
}

// The supervision (timeout, kill order, guard, settling once) is tested once in src/process/detached.test.ts. This file has what is osascript's own.
describe("spawnOsascript", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("runs the absolute path directly with the rest as the argument array, every stream ignored, never through a shell", async () => {
    const child = start();
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    child.emit("exit", 0, null);
    expect(await result).toBe("ok");
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(OSASCRIPT, ARGV.slice(1), { stdio: "ignore" });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("env");
  });

  it("resolves failed, never a rejection, for a non-zero exit code (an AppleScript error, a refused permission), a signal, an error, and a spawn that throws", async () => {
    const spawnOsascript = await realSpawnOsascript();
    const code = start();
    const failed = spawnOsascript(ARGV);
    code.emit("exit", 1, null);
    expect(await failed).toBe("failed");
    const signalled = start();
    const killed = spawnOsascript(ARGV);
    signalled.emit("exit", null, "SIGTERM");
    expect(await killed).toBe("failed");
    const broken = start();
    const unstarted = spawnOsascript(ARGV);
    broken.emit("error", new Error(`spawn ${OSASCRIPT} ENOENT`));
    expect(await unstarted).toBe("failed");
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
    expect(await spawnOsascript(ARGV)).toBe("failed");
  });

  it("kills osascript and resolves timeout after 10 seconds, not before, and an exit after the kill keeps it a timeout", async () => {
    const child = start();
    const spawnOsascript = await realSpawnOsascript();
    let settled = false;
    const result = spawnOsascript(ARGV).then((outcome) => { settled = true; return outcome; });
    await vi.advanceTimersByTimeAsync(9999);
    expect(settled).toBe(false);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe("timeout");
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    child.emit("exit", null, "SIGKILL");
    expect(await result).toBe("timeout");
  });

  it("guards the child on the real process while it runs (an osascript waiting on a permission prompt must not outlive Mirante), and lets go when it ends", async () => {
    const child = start();
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    const added = process.listeners("exit").filter((listener) => !before.includes(listener));
    expect(added).toHaveLength(1);
    added[0]?.(0);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    child.emit("exit", 0, null);
    await result;
    expect(process.listeners("exit")).toEqual(before);
  });

  it.each([[[]], [["osascript", "-e", "x"]], [["./osascript", "-e", "x"]], [["usr/bin/osascript", "-e", "x"]], [["", "-e", "x"]]])("refuses the non-absolute program in %j and starts nothing", async (argv) => {
    const spawnOsascript = await realSpawnOsascript();
    expect(() => spawnOsascript(argv)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
