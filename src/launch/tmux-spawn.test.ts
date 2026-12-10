import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const TMUX = "/opt/jarbas-test/bin/tmux";
const ARGV = [TMUX, "new-window", "-n", "jarbas", "-c", "/work/app", "--", "/opt/jarbas-test/bin/claude", "--resume", "abc"];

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

// The supervision (timeout, kill order, guard, settling once) is tested once in src/process/detached.test.ts. This file has what is tmux's own.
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

  it("resolves true only for exit code 0, and false, never a rejection, for a non-zero code, a signal, an error, and a spawn that throws", async () => {
    const spawnTmux = await realSpawnTmux();
    const code = start();
    const failed = spawnTmux(ARGV);
    code.emit("exit", 1, null);
    expect(await failed).toBe(false);
    const signalled = start();
    const killed = spawnTmux(ARGV);
    signalled.emit("exit", null, "SIGTERM");
    expect(await killed).toBe(false);
    const broken = start();
    const unstarted = spawnTmux(ARGV);
    broken.emit("error", new Error(`spawn ${TMUX} ENOENT`));
    expect(await unstarted).toBe(false);
    vi.mocked(spawn).mockImplementation(() => { throw new Error("EAGAIN"); });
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

  it("guards the child on the real process while it runs, and lets go when it ends", async () => {
    const child = start();
    const before = process.listeners("exit");
    const spawnTmux = await realSpawnTmux();
    const result = spawnTmux(ARGV);
    const added = process.listeners("exit").filter((listener) => !before.includes(listener));
    expect(added).toHaveLength(1);
    added[0]?.(0);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    child.emit("exit", 0, null);
    await result;
    expect(process.listeners("exit")).toEqual(before);
  });

  it.each([[[]], [["tmux", "new-window"]], [["./tmux", "new-window"]], [["bin/tmux", "new-window"]], [["", "new-window"]]])("refuses the non-absolute program in %j and starts nothing", async (argv) => {
    const spawnTmux = await realSpawnTmux();
    expect(() => spawnTmux(argv)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});

describe("spawnTmuxPanes", () => {
  beforeEach(() => { vi.mocked(spawn).mockReset(); });

  it("runs the absolute path with exactly list-panes -a -F and the format as one argument, stdin closed, stdout and stderr piped, never through a shell", async () => {
    vi.mocked(spawn).mockReturnValue(new FakeChild() as unknown as ReturnType<typeof spawn>);
    const { spawnTmuxPanes } = await vi.importActual<typeof import("./tmux-spawn.js")>("./tmux-spawn.js");
    spawnTmuxPanes(TMUX);
    expect(vi.mocked(spawn)).toHaveBeenCalledExactlyOnceWith(TMUX, ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"], { stdio: ["ignore", "pipe", "pipe"] });
    expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("shell");
    expect(vi.mocked(spawn).mock.calls[0]?.[2]).not.toHaveProperty("env");
  });

  it.each(["tmux", "./tmux", "bin/tmux", ""])("refuses the non-absolute program %j and starts nothing", async (command) => {
    const { spawnTmuxPanes } = await vi.importActual<typeof import("./tmux-spawn.js")>("./tmux-spawn.js");
    expect(() => spawnTmuxPanes(command)).toThrow("absolute path");
    expect(vi.mocked(spawn)).not.toHaveBeenCalled();
  });
});
