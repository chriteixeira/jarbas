import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { guardChild } from "./child-guard.js";

const EVENTS = ["exit", "SIGHUP", "SIGTERM"];

function fakeChild(): { kill: ReturnType<typeof vi.fn<(signal?: NodeJS.Signals) => boolean>> } {
  return { kill: vi.fn(() => true) };
}

function counts(hook: EventEmitter): number[] {
  return EVENTS.map((event) => hook.listenerCount(event));
}

describe("guardChild", () => {
  it("registers one handler each for exit, SIGHUP, and SIGTERM, and nothing else", () => {
    const hook = new EventEmitter();
    guardChild(fakeChild(), hook, vi.fn());
    expect(counts(hook)).toEqual([1, 1, 1]);
    expect(hook.eventNames().sort()).toEqual([...EVENTS].sort());
  });

  it("SIGKILLs the child on exit and sends no signal", () => {
    const hook = new EventEmitter();
    const child = fakeChild();
    const raise = vi.fn();
    guardChild(child, hook, raise);
    hook.emit("exit");
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expect(raise).not.toHaveBeenCalled();
  });

  it.each(["SIGHUP", "SIGTERM"] as const)("on %s kills the child, removes every handler, then raises the same signal", (signal) => {
    const hook = new EventEmitter();
    const child = fakeChild();
    const handlersAtRaise: number[][] = [];
    const raise = vi.fn(() => { handlersAtRaise.push(counts(hook)); });
    guardChild(child, hook, raise);
    hook.emit(signal);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expect(raise).toHaveBeenCalledExactlyOnceWith(signal);
    expect(handlersAtRaise).toEqual([[0, 0, 0]]);
    expect(counts(hook)).toEqual([0, 0, 0]);
  });

  it("still raises the signal when the child is already gone and kill throws", () => {
    const hook = new EventEmitter();
    const child = { kill: vi.fn(() => { throw new Error("ESRCH"); }) };
    const raise = vi.fn();
    guardChild(child, hook, raise);
    hook.emit("SIGTERM");
    expect(raise).toHaveBeenCalledExactlyOnceWith("SIGTERM");
  });

  it("the returned release removes every handler, and a second call does nothing", () => {
    const hook = new EventEmitter();
    const child = fakeChild();
    const release = guardChild(child, hook, vi.fn());
    release();
    release();
    expect(counts(hook)).toEqual([0, 0, 0]);
    hook.emit("exit");
    expect(child.kill).not.toHaveBeenCalled();
  });

  it("defaults to the real process and raises on the process itself", () => {
    const before = EVENTS.map((event) => process.listeners(event as NodeJS.Signals).length);
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const child = fakeChild();
      const release = guardChild(child);
      const added = process.listeners("SIGTERM").slice(before[2]);
      expect(added).toHaveLength(1);
      added[0]?.("SIGTERM");
      expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
      expect(kill).toHaveBeenCalledExactlyOnceWith(process.pid, "SIGTERM");
      release();
    } finally {
      kill.mockRestore();
    }
    expect(EVENTS.map((event) => process.listeners(event as NodeJS.Signals).length)).toEqual(before);
  });
});
