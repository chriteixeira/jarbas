import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const TMUX = "/opt/mirante-test/bin/tmux";
const ARGV = [TMUX, "new-window", "-t", "%7", "-n", "mirante", "-c", "/work/app", "--", "/opt/mirante-test/bin/claude", "--resume", "abc"];

class FakeChild extends EventEmitter {
  kill = vi.fn(() => true);
}

// test/setup.ts replaces this module for every other test; here the real one runs against a mocked spawn.
async function realSpawnTmux(): Promise<typeof import("./tmux-spawn.js")["spawnTmux"]> {
  return (await vi.importActual<typeof import("./tmux-spawn.js")>("./tmux-spawn.js")).spawnTmux;
}

function start() {
  const child = new FakeChild();
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
  return child;
}

describe("spawnTmux", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("runs the absolute path directly with the rest as the argument array, every stream ignored, never through a shell", async () => {
    const child = start();
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    child.emit("exit", 0, null);
    expect(await result).toBe(true);
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(TMUX, ARGV.slice(1), { stdio: "ignore" });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("env");
  });

  it("resolves false for a non-zero exit code and for a signal", async () => {
    const spawnTmux = await realSpawnTmux();
    const first = start();
    const failed = spawnTmux(ARGV);
    first.emit("exit", 1, null);
    expect(await failed).toBe(false);
    const second = start();
    const killed = spawnTmux(ARGV);
    second.emit("exit", null, "SIGTERM");
    expect(await killed).toBe(false);
  });

  it("resolves false, and does not reject, when the program cannot be started", async () => {
    const child = start();
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    child.emit("error", new Error(`spawn ${TMUX} ENOENT`));
    expect(await result).toBe(false);
  });

  it("resolves false when spawn itself throws", async () => {
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
    const spawnTmux = await realSpawnTmux();
    expect(await spawnTmux(ARGV)).toBe(false);
  });

  it("kills tmux and resolves false after 3 seconds, not before", async () => {
    const child = start();
    const spawnTmux = await realSpawnTmux();
    let settled = false;
    const result = spawnTmux(ARGV).then((ok) => { settled = true; return ok; });
    await vi.advanceTimersByTimeAsync(2999);
    expect(settled).toBe(false);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(false);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
  });

  it("does not kill a tmux that exited in time, and settles once when an error follows the exit", async () => {
    const child = start();
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    child.emit("exit", 0, null);
    child.emit("error", new Error("late"));
    expect(await result).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it.each([[[]], [["tmux", "new-window"]], [["./tmux", "new-window"]], [["bin/tmux", "new-window"]], [["", "new-window"]]])("refuses the non-absolute program in %j and starts nothing", async (argv) => {
    const spawnTmux = await realSpawnTmux();
    expect(() => spawnTmux(argv)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});

/** The exit listeners that were not there before `before`. */
function addedExitListeners(before: NodeJS.ExitListener[]): NodeJS.ExitListener[] {
  return process.listeners("exit").filter((listener) => !before.includes(listener));
}

describe("spawnTmux and Mirante quitting while the child runs", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("registers one synchronous exit handler while tmux runs, and it sends SIGKILL", async () => {
    const child = start();
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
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
  ])("removes the handler when tmux %s", async (_name, end) => {
    const child = start();
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    expect(addedExitListeners(before)).toHaveLength(1);
    end(child);
    await result;
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("removes the handler when the timeout kills the child", async () => {
    start();
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    await vi.advanceTimersByTimeAsync(3000);
    await result;
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("leaves no handler when spawn itself throws", async () => {
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    await spawnTmux(ARGV);
    expect(addedExitListeners(before)).toHaveLength(0);
  });

  it("leaks no handler over repeated opens", async () => {
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    for (let open = 0; open < 12; open += 1) {
      const child = start();
      const result = spawnTmux(ARGV);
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

describe("spawnTmux and a fatal signal while the child runs", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it.each(["SIGHUP", "SIGTERM"] as const)("on %s kills the child, removes its handlers, and sends the same signal to Mirante", async (signal) => {
    const child = start();
    const raised = vi.spyOn(process, "kill").mockImplementation(() => true);
    const beforeSignal = process.listeners(signal);
    const beforeExit = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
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
    const spawnTmux = await realSpawnTmux();
    for (let run = 0; run < 12; run += 1) {
      const child = start();
      const result = spawnTmux(ARGV);
      expect(addedSignalListeners("SIGHUP", beforeHup)).toHaveLength(1);
      child.emit("exit", 0, null);
      await result;
    }
    expect(process.listeners("SIGHUP")).toEqual(beforeHup);
    expect(process.listeners("SIGTERM")).toEqual(beforeTerm);
  });
});
