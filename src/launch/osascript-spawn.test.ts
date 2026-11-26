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

  it("resolves failed for a non-zero exit code (an AppleScript error, a refused permission) and for a signal", async () => {
    const spawnOsascript = await realSpawnOsascript();
    const first = start();
    const failed = spawnOsascript(ARGV);
    first.emit("exit", 1, null);
    expect(await failed).toBe("failed");
    const second = start();
    const killed = spawnOsascript(ARGV);
    second.emit("exit", null, "SIGTERM");
    expect(await killed).toBe("failed");
  });

  it("resolves failed, and does not reject, when the program cannot be started", async () => {
    const child = start();
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    child.emit("error", new Error(`spawn ${OSASCRIPT} ENOENT`));
    expect(await result).toBe("failed");
  });

  it("resolves failed when spawn itself throws", async () => {
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
    const spawnOsascript = await realSpawnOsascript();
    expect(await spawnOsascript(ARGV)).toBe("failed");
  });

  it("kills osascript and resolves timeout after 10 seconds, not before", async () => {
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
  });

  it("does not kill an osascript that exited in time, and settles once when an error follows the exit", async () => {
    const child = start();
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    child.emit("exit", 0, null);
    child.emit("error", new Error("late"));
    expect(await result).toBe("ok");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it("keeps the exit after a kill from turning a timeout into a failure", async () => {
    const child = start();
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    await vi.advanceTimersByTimeAsync(10_000);
    child.emit("exit", null, "SIGKILL");
    expect(await result).toBe("timeout");
  });

  it.each([[[]], [["osascript", "-e", "x"]], [["./osascript", "-e", "x"]], [["usr/bin/osascript", "-e", "x"]], [["", "-e", "x"]]])("refuses the non-absolute program in %j and starts nothing", async (argv) => {
    const spawnOsascript = await realSpawnOsascript();
    expect(() => spawnOsascript(argv)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});

/** The exit listeners that were not there before `before`. */
function addedExitListeners(before: NodeJS.ExitListener[]): NodeJS.ExitListener[] {
  return process.listeners("exit").filter((listener) => !before.includes(listener));
}

describe("spawnOsascript and Mirante quitting while the child runs", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("registers one synchronous exit handler while osascript runs, and it sends SIGKILL", async () => {
    const child = start();
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    const added = addedExitListeners(before);
    expect(added).toHaveLength(1);
    expect(child.kill).not.toHaveBeenCalled();
    added[0]?.(0);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    child.emit("exit", null, "SIGKILL");
    await result;
  });

  it.each([
    ["exits", (child: FakeChild) => child.emit("exit", 0, null)],
    ["exits with an error code", (child: FakeChild) => child.emit("exit", 1, null)],
    ["cannot be started", (child: FakeChild) => child.emit("error", new Error("spawn ENOENT"))],
  ])("removes the handler when osascript %s", async (_name, end) => {
    const child = start();
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    expect(addedExitListeners(before)).toHaveLength(1);
    end(child);
    await result;
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("removes the handler when the timeout kills the child", async () => {
    start();
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("leaves no handler when spawn itself throws", async () => {
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    await spawnOsascript(ARGV);
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("leaks no handler over repeated opens", async () => {
    const before = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    for (let open = 0; open < 12; open += 1) {
      const child = start();
      const result = spawnOsascript(ARGV);
      child.emit("exit", 0, null);
      await result;
    }
    expect(process.listeners("exit")).toEqual(before);
  });
});


/** The listeners for `signal` that were not there before `before`. */
function addedSignalListeners(signal: NodeJS.Signals, before: readonly unknown[]): Array<(signal: NodeJS.Signals) => void> {
  return process.listeners(signal).filter((listener) => !before.includes(listener));
}

describe("spawnOsascript and a fatal signal while the child runs", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it.each(["SIGHUP", "SIGTERM"] as const)("on %s kills the child, removes its handlers, and sends the same signal to Mirante", async (signal) => {
    const child = start();
    const raised = vi.spyOn(process, "kill").mockImplementation(() => true);
    const beforeSignal = process.listeners(signal);
    const beforeExit = process.listeners("exit");
    const spawnOsascript = await realSpawnOsascript();
    const result = spawnOsascript(ARGV);
    const added = addedSignalListeners(signal, beforeSignal);
    expect(added).toHaveLength(1);
    expect(child.kill).not.toHaveBeenCalled();
    added[0]?.(signal);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expect(raised).toHaveBeenCalledExactlyOnceWith(process.pid, signal);
    expect(addedSignalListeners(signal, beforeSignal)).toHaveLength(0);
    expect(addedExitListeners(beforeExit)).toHaveLength(0);
    child.emit("exit", null, "SIGKILL");
    await result;
  });

  it("removes the signal handlers when the child ends, so nothing piles up", async () => {
    const beforeHup = process.listeners("SIGHUP");
    const beforeTerm = process.listeners("SIGTERM");
    const spawnOsascript = await realSpawnOsascript();
    for (let run = 0; run < 12; run += 1) {
      const child = start();
      const result = spawnOsascript(ARGV);
      expect(addedSignalListeners("SIGHUP", beforeHup)).toHaveLength(1);
      child.emit("exit", 0, null);
      await result;
    }
    expect(process.listeners("SIGHUP")).toEqual(beforeHup);
    expect(process.listeners("SIGTERM")).toEqual(beforeTerm);
  });
});
