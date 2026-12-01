import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDetached } from "./detached.js";
import type { DetachedProcess } from "./detached.js";

const TIMEOUT_MS = 1000;

class FakeChild extends EventEmitter {
  kill = vi.fn(() => true);
}

/** `runDetached` over a fake child that the test ends by hand. The guard registers on the real `process`, as it does in the app. */
function run(timeoutMs = TIMEOUT_MS) {
  const child = new FakeChild();
  const start = vi.fn(() => child as unknown as DetachedProcess);
  return { child, start, result: runDetached(start, timeoutMs) };
}

/** The listeners for `event` that were not there before `before`. */
function added(event: NodeJS.Signals | "exit", before: readonly unknown[]): Array<() => void> {
  const now = process.listeners(event as NodeJS.Signals) as unknown as Array<() => void>;
  return now.filter((listener) => !before.includes(listener));
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("runDetached outcomes", () => {
  it.each([
    ["exit code 0", (child: FakeChild) => child.emit("exit", 0, null), "ok"],
    ["a non-zero exit code", (child: FakeChild) => child.emit("exit", 1, null), "failed"],
    ["a signal", (child: FakeChild) => child.emit("exit", null, "SIGTERM"), "failed"],
    ["an error event (the program cannot be started)", (child: FakeChild) => child.emit("error", new Error("spawn ENOENT")), "failed"],
  ] as [string, (child: FakeChild) => void, string][])("is %s -> %s", async (_name, end, outcome) => {
    const { child, result } = run();
    end(child);
    expect(await result).toBe(outcome);
  });

  it("is failed, and does not reject, when the start itself throws", async () => {
    const before = process.listeners("exit");
    expect(await runDetached(() => { throw new Error("EAGAIN"); }, TIMEOUT_MS)).toBe("failed");
    expect(added("exit", before)).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles once: an error after the exit changes nothing, and the timer is gone so nothing is killed later", async () => {
    const { child, result } = run();
    child.emit("exit", 0, null);
    child.emit("error", new Error("late"));
    expect(await result).toBe("ok");
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS * 5);
    expect(child.kill).not.toHaveBeenCalled();
  });
});

describe("runDetached error events and a kill that fails", () => {
  it("survives a second error event, and any later one, and fails once", async () => {
    const { child, result } = run();
    child.emit("error", new Error("first"));
    expect(await result).toBe("failed");
    expect(() => child.emit("error", new Error("second"))).not.toThrow(); // A listener is still there: with none, emit would throw.
  });

  it("is still a timeout when the SIGKILL throws (EINVAL, ENOSYS), and nothing is thrown out of the timer", async () => {
    const { child, result } = run();
    child.kill.mockImplementation(() => { throw new Error("EINVAL"); });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await result).toBe("timeout");
  });

  it("is still a timeout when the SIGKILL makes the child emit an error at once (EPERM)", async () => {
    const { child, result } = run();
    child.kill.mockImplementation(() => { child.emit("error", new Error("EPERM")); return false; });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await result).toBe("timeout");
  });
});

describe("runDetached timeout", () => {
  it("kills the child with SIGKILL only, at the timeout and not before, and answers timeout at once", async () => {
    const { child, result } = run();
    let settled = false;
    void result.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe("timeout");
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL"); // No SIGTERM and no grace: the child is not waited for.
  });

  it("keeps the exit that follows the kill from turning the timeout into a failure", async () => {
    const { child, result } = run();
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    child.emit("exit", null, "SIGKILL");
    expect(await result).toBe("timeout");
  });

  it("uses the timeout it is given", async () => {
    const { child, result } = run(10_000);
    await vi.advanceTimersByTimeAsync(9999);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe("timeout");
  });
});

describe("runDetached and Mirante quitting while the child runs", () => {
  it("registers one synchronous exit handler while the child runs, and it sends SIGKILL", async () => {
    const before = process.listeners("exit");
    const { child, result } = run();
    const handlers = added("exit", before);
    expect(handlers).toHaveLength(1);
    expect(child.kill).not.toHaveBeenCalled();
    handlers[0]?.();
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    child.emit("exit", null, "SIGKILL");
    await result;
  });

  it.each([
    ["exits", (child: FakeChild) => child.emit("exit", 0, null)],
    ["exits with an error code", (child: FakeChild) => child.emit("exit", 1, null)],
    ["cannot be started", (child: FakeChild) => child.emit("error", new Error("spawn ENOENT"))],
    ["is killed by the timeout", () => vi.advanceTimersByTime(TIMEOUT_MS)],
  ] as [string, (child: FakeChild) => unknown][])("removes every handler when the child %s", async (_name, end) => {
    const beforeExit = process.listeners("exit");
    const beforeHup = process.listeners("SIGHUP");
    const beforeTerm = process.listeners("SIGTERM");
    const { child, result } = run();
    expect(added("exit", beforeExit)).toHaveLength(1);
    expect(added("SIGHUP", beforeHup)).toHaveLength(1);
    expect(added("SIGTERM", beforeTerm)).toHaveLength(1);
    await end(child);
    await result;
    expect(added("exit", beforeExit)).toHaveLength(0);
    expect(added("SIGHUP", beforeHup)).toHaveLength(0);
    expect(added("SIGTERM", beforeTerm)).toHaveLength(0);
  });

  it.each(["SIGHUP", "SIGTERM"] as const)("on %s kills the child, removes its handlers, and sends the same signal to Mirante", async (signal) => {
    const raised = vi.spyOn(process, "kill").mockImplementation(() => true);
    const beforeSignal = process.listeners(signal);
    const beforeExit = process.listeners("exit");
    const { child, result } = run();
    const handlers = added(signal, beforeSignal);
    expect(handlers).toHaveLength(1);
    expect(child.kill).not.toHaveBeenCalled();
    handlers[0]?.();
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expect(raised).toHaveBeenCalledExactlyOnceWith(process.pid, signal);
    expect(added(signal, beforeSignal)).toHaveLength(0);
    expect(added("exit", beforeExit)).toHaveLength(0);
    child.emit("exit", null, "SIGKILL");
    await result;
  });

  it("leaks no handler over repeated runs", async () => {
    const before = { exit: process.listeners("exit"), hup: process.listeners("SIGHUP"), term: process.listeners("SIGTERM") };
    for (let open = 0; open < 12; open += 1) {
      const { child, result } = run();
      child.emit("exit", 0, null);
      await result;
    }
    expect(process.listeners("exit")).toEqual(before.exit);
    expect(process.listeners("SIGHUP")).toEqual(before.hup);
    expect(process.listeners("SIGTERM")).toEqual(before.term);
  });
});
