import { describe, expect, it, vi } from "vitest";
import { RUNNING_GATE_TIMEOUT_MS, createRunningRead } from "./running.js";
import type { RunningReadDeps, RunningSession } from "./running.js";

const PROGRAM = "/opt/jarbas-test/bin/claude";
const ONE: RunningSession[] = [{ provider: "claude-code", nativeId: "0b9c4a52-6f1e-4c43-9a3e-1f2d3c4b5a69", pid: 4242, status: "busy" }];

function deps(overrides: Partial<RunningReadDeps> = {}) {
  const allowed = vi.fn(async () => true);
  const program = vi.fn(async (): Promise<string | undefined> => PROGRAM);
  const read = vi.fn(async (): Promise<RunningSession[]> => ONE);
  return { allowed, program, read, ...overrides };
}

const signal = (): AbortSignal => new AbortController().signal;

describe("createRunningRead", () => {
  it("asks the gate, then finds the program, then reads it with the run's signal", async () => {
    const fakes = deps();
    const live = signal();
    expect(await createRunningRead(fakes)(live)).toEqual(ONE);
    expect(fakes.read).toHaveBeenCalledExactlyOnceWith(PROGRAM, live);
  });

  it.each([
    ["the gate says no", { allowed: async () => false }],
    ["the gate throws (a config that cannot be read)", { allowed: async () => { throw new Error("EACCES /home/me/.jarbas/config.json"); } }],
  ])("starts nothing and looks for nothing when %s", async (_name, overrides) => {
    const fakes = deps(overrides);
    expect(await createRunningRead(fakes)(signal())).toEqual([]);
    expect(fakes.program).not.toHaveBeenCalled();
    expect(fakes.read).not.toHaveBeenCalled();
  });

  it("starts nothing when the gate does not answer in time", async () => {
    vi.useFakeTimers();
    try {
      const fakes = deps({ allowed: () => new Promise<boolean>(() => undefined) });
      const result = createRunningRead(fakes)(signal());
      await vi.advanceTimersByTimeAsync(RUNNING_GATE_TIMEOUT_MS);
      expect(await result).toEqual([]);
      expect(fakes.read).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts nothing when the program is not found", async () => {
    const fakes = deps({ program: async () => undefined });
    expect(await createRunningRead(fakes)(signal())).toEqual([]);
    expect(fakes.read).not.toHaveBeenCalled();
  });

  it("is empty, never a rejection or an error text, when a step throws", async () => {
    const fakes = deps({ program: async () => { throw new Error(`detect failed at ${PROGRAM}`); } });
    await expect(createRunningRead(fakes)(signal())).resolves.toEqual([]);
    await expect(createRunningRead(deps({ read: async () => { throw new Error("boom"); } }))(signal())).resolves.toEqual([]);
  });

  it("asks nothing when it is already aborted, and starts nothing when it is aborted while the gate or the detection runs", async () => {
    const aborted = new AbortController();
    aborted.abort();
    const first = deps();
    expect(await createRunningRead(first)(aborted.signal)).toEqual([]);
    expect(first.allowed).not.toHaveBeenCalled();
    const during = new AbortController();
    const gate = deps({ allowed: async () => { during.abort(); return true; } });
    expect(await createRunningRead(gate)(during.signal)).toEqual([]);
    expect(gate.program).not.toHaveBeenCalled();
    const later = new AbortController();
    const detect = deps({ program: async () => { later.abort(); return PROGRAM; } });
    expect(await createRunningRead(detect)(later.signal)).toEqual([]);
    expect(detect.read).not.toHaveBeenCalled();
  });
});
