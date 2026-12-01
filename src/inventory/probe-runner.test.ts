import { afterEach, describe, expect, it, vi } from "vitest";
import { VERSION_STOP_WAIT_MS } from "./check.js";
import type { InventoryProbe, ProbeUpdate } from "./probe.js";
import { createProbeRunner } from "./probe-runner.js";

const UPDATE: ProbeUpdate = { provider: "codex", installed: true };
const OTHER: ProbeUpdate = { provider: "claude-code", installed: false };

afterEach(() => { vi.useRealTimers(); });

/** A probe the test drives: it records each run's `onUpdate` and `signal`, and a run ends when the test calls its `finish`. */
function drivenProbe() {
  const runs: { emit: (update: ProbeUpdate) => void; signal: AbortSignal; finish: () => void }[] = [];
  const probe = vi.fn<InventoryProbe>((emit, signal) => new Promise<void>((resolve) => { runs.push({ emit, signal, finish: resolve }); }));
  return { probe, runs };
}

/** Lets every pending microtask run. */
const settle = (): Promise<void> => new Promise<void>((resolve) => { setImmediate(resolve); });

describe("createProbeRunner", () => {
  it("starts the probe with a live signal and hands on its updates", async () => {
    const { probe, runs } = drivenProbe();
    const updates: ProbeUpdate[] = [];
    createProbeRunner().start(probe, (update) => { updates.push(update); }, vi.fn());
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    expect(runs[0]?.signal.aborted).toBe(false);
    runs[0]?.emit(UPDATE);
    expect(updates).toEqual([UPDATE]);
  });

  it("drops the updates of a run that was aborted, including ones that arrive after it was replaced, and keeps the new run's", async () => {
    const { probe, runs } = drivenProbe();
    const runner = createProbeRunner();
    const updates: ProbeUpdate[] = [];
    runner.start(probe, (update) => { updates.push(update); }, vi.fn());
    await vi.waitFor(() => { expect(runs).toHaveLength(1); });
    runner.abort();
    runs[0]?.emit(UPDATE); // After the abort: dropped.
    runner.start(probe, (update) => { updates.push(update); }, vi.fn());
    runs[0]?.finish();
    await vi.waitFor(() => { expect(runs).toHaveLength(2); });
    runs[0]?.emit(UPDATE); // After a newer run began: still dropped.
    runs[1]?.emit(OTHER);
    expect(updates).toEqual([OTHER]);
  });

  it("starts a run only after the run before it has ended, and aborts that earlier run itself", async () => {
    const { probe, runs } = drivenProbe();
    const runner = createProbeRunner();
    runner.start(probe, vi.fn(), vi.fn());
    await vi.waitFor(() => { expect(runs).toHaveLength(1); });
    runner.start(probe, vi.fn(), vi.fn()); // Without an abort in between: the runner cancels the first run on its own.
    expect(runs[0]?.signal.aborted).toBe(true);
    await settle();
    expect(probe).toHaveBeenCalledOnce(); // The second waits for the first to end.
    runs[0]?.finish();
    await vi.waitFor(() => { expect(runs).toHaveLength(2); });
    expect(runs[1]?.signal.aborted).toBe(false);
  });

  it("starts nothing for a run that was aborted before its turn", async () => {
    const { probe, runs } = drivenProbe();
    const runner = createProbeRunner();
    runner.start(probe, vi.fn(), vi.fn());
    await vi.waitFor(() => { expect(runs).toHaveLength(1); });
    runner.start(probe, vi.fn(), vi.fn());
    runner.abort(); // The second run is queued behind the first and is cancelled before it starts.
    runs[0]?.finish();
    await settle();
    await settle();
    expect(probe).toHaveBeenCalledOnce();
  });

  it.each([
    ["rejects", async (): Promise<void> => { throw new Error("boom /Users/someone"); }],
    ["throws before it returns a promise", ((): Promise<void> => { throw new Error("boom"); }) as InventoryProbe],
  ])("calls onFailure once, with no unhandled rejection, when the probe %s, and the next run still starts", async (_name, failing) => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const runner = createProbeRunner();
      const onFailure = vi.fn();
      runner.start(failing, vi.fn(), onFailure);
      await vi.waitFor(() => { expect(onFailure).toHaveBeenCalledOnce(); });
      await settle();
      expect(onFailure).toHaveBeenCalledOnce();
      const next = drivenProbe();
      runner.start(next.probe, vi.fn(), onFailure);
      await vi.waitFor(() => { expect(next.probe).toHaveBeenCalledOnce(); });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("does not call onFailure for a run that was aborted", async () => {
    const runner = createProbeRunner();
    const onFailure = vi.fn();
    runner.start(async (_emit, signal) => { await new Promise<void>((resolve) => { signal.addEventListener("abort", () => { resolve(); }); }); throw new Error("after the abort"); }, vi.fn(), onFailure);
    await settle();
    await runner.stop();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("is safe to abort twice, or with nothing running", () => {
    const runner = createProbeRunner();
    expect(() => { runner.abort(); runner.abort(); }).not.toThrow();
  });

  describe("stop", () => {
    it("aborts the run and resolves as soon as it has ended", async () => {
      const { probe, runs } = drivenProbe();
      const runner = createProbeRunner();
      runner.start(probe, vi.fn(), vi.fn());
      await vi.waitFor(() => { expect(runs).toHaveLength(1); });
      let stopped = false;
      const stopping = runner.stop().then(() => { stopped = true; });
      expect(runs[0]?.signal.aborted).toBe(true);
      await settle();
      expect(stopped).toBe(false); // The run has not ended yet.
      runs[0]?.finish();
      await stopping;
      expect(stopped).toBe(true);
    });

    it("resolves with nothing running", async () => {
      await expect(createProbeRunner().stop()).resolves.toBeUndefined();
    });

    it("gives up after the bounded wait when a run does not end, and not before", async () => {
      const { probe, runs } = drivenProbe();
      const runner = createProbeRunner();
      runner.start(probe, vi.fn(), vi.fn());
      await vi.waitFor(() => { expect(runs).toHaveLength(1); });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let stopped = false;
      const stopping = runner.stop().then(() => { stopped = true; });
      await vi.advanceTimersByTimeAsync(VERSION_STOP_WAIT_MS - 1);
      expect(stopped).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await stopping;
      expect(stopped).toBe(true);
    });

    it("takes the wait from its argument", async () => {
      const { probe, runs } = drivenProbe();
      const runner = createProbeRunner(25);
      runner.start(probe, vi.fn(), vi.fn());
      await vi.waitFor(() => { expect(runs).toHaveLength(1); });
      const started = Date.now();
      await runner.stop();
      expect(Date.now() - started).toBeLessThan(VERSION_STOP_WAIT_MS);
    });
  });
});
