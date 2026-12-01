import { afterEach, describe, expect, it, vi } from "vitest";
import { raceTimeout, TIMED_OUT, within } from "./within.js";

afterEach(() => { vi.useRealTimers(); });

describe("raceTimeout", () => {
  it("resolves with the value of a task that is in time, a synchronous one included", async () => {
    expect(await raceTimeout(async () => "late", 50)).toBe("late");
    expect(await raceTimeout(() => 7, 50)).toBe(7);
  });

  it("resolves with TIMED_OUT when the time runs out first, not a moment before", async () => {
    vi.useFakeTimers();
    let state = "waiting";
    const result = raceTimeout(() => new Promise<string>(() => undefined), 1000).then((value) => { state = value === TIMED_OUT ? "timed out" : "value"; });
    await vi.advanceTimersByTimeAsync(999);
    expect(state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(state).toBe("timed out");
  });

  it("rejects with the task's own error, also when it throws synchronously", async () => {
    const own = new Error("own");
    await expect(raceTimeout(async () => { throw own; }, 50)).rejects.toBe(own);
    await expect(raceTimeout((): string => { throw own; }, 50)).rejects.toBe(own);
  });

  it("clears its timer when the task ends first, and when it fails", async () => {
    vi.useFakeTimers();
    await raceTimeout(async () => 1, 1000);
    await raceTimeout(async () => { throw new Error("x"); }, 1000).catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops a failure that comes after the time is up instead of leaving an unhandled rejection", async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      let fail: (error: Error) => void = () => undefined;
      const result = raceTimeout(() => new Promise<string>((_resolve, reject) => { fail = reject; }), 10);
      await vi.advanceTimersByTimeAsync(10);
      expect(await result).toBe(TIMED_OUT);
      fail(new Error("late"));
      vi.useRealTimers();
      await new Promise<void>((resolve) => { setImmediate(resolve); });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

describe("within", () => {
  it("returns the value in time, and undefined for a timeout or a failure, which it never lets through", async () => {
    expect(await within(async () => false, 50)).toBe(false);
    expect(await within(async () => { throw new Error("x"); }, 50)).toBeUndefined();
    expect(await within((): boolean => { throw new Error("sync"); }, 50)).toBeUndefined();
    expect(await within(() => new Promise<boolean>(() => undefined), 10)).toBeUndefined();
  });
});
