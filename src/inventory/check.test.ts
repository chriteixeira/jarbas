import { afterEach, describe, expect, it, vi } from "vitest";
import { errnoError, scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { runBounded } from "../process/run-bounded.js";
import { VERSION_DEADLINE_MS, VERSION_GRACE_MS, VERSION_MAX_BYTES, PROBE_STOP_WAIT_MS, VERSION_WORST_CASE_MS, runVersionCheck } from "./check.js";
import type { VersionCheckOptions } from "./check.js";

// Calls through to the real runner; only records what the check hands it.
vi.mock("../process/run-bounded.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../process/run-bounded.js")>();
  return { ...actual, runBounded: vi.fn(actual.runBounded) };
});

const PROGRAM = "/opt/jarbas-test/bin/claude";

/** A hook that records the guard's handlers. */
function fakeHook() {
  const live = new Map<string, () => void>();
  return {
    live,
    once: (event: string, listener: () => void) => { live.set(event, listener); },
    off: (event: string, listener: () => void) => { if (live.get(event) === listener) live.delete(event); },
  };
}

function check(reply: Reply, overrides: VersionCheckOptions = {}) {
  const fake = scriptedOpencode(() => reply);
  const hook = fakeHook();
  const result = runVersionCheck(PROGRAM, { spawnProcess: fake.spawnProcess, processHook: hook, ...overrides });
  return { ...fake, hook, result };
}

afterEach(() => { vi.useRealTimers(); });

describe("runVersionCheck", () => {
  it("starts the given path with exactly --version and returns the parsed version", async () => {
    const { result, calls } = check({ stdout: "2.1.150 (Claude Code)\n", code: 0 });
    expect(await result).toBe("2.1.150");
    expect(calls).toEqual([{ command: PROGRAM, args: ["--version"] }]);
  });

  it.each([
    ["codex-cli 0.167.2\n", "0.167.2"],
    ["opencode v2.4.2\n", "2.4.2"],
  ])("reads %j", async (stdout, expected) => {
    expect(await check({ stdout }).result).toBe(expected);
  });

  it("is undefined on a non-zero exit, even when the output has a version", async () => {
    expect(await check({ stdout: "opencode v2.4.2\n", code: 1 }).result).toBeUndefined();
  });

  it.each(["", "garbage output", "no version here\n"])("is undefined for output without a version: %j", async (stdout) => {
    expect(await check({ stdout }).result).toBeUndefined();
  });

  it("is undefined, never a throw, when the program cannot be started", async () => {
    expect(await check({ throws: errnoError("ENOENT") }).result).toBeUndefined();
    expect(await check({ throws: errnoError("EACCES") }).result).toBeUndefined();
    expect(await check({ error: errnoError("ENOEXEC") }).result).toBeUndefined();
  });

  it("stops a child that does not answer: SIGTERM at the deadline, SIGKILL one grace later, and the result is undefined", async () => {
    vi.useFakeTimers();
    const { result, children } = check({ hang: true, ignoreTerm: true });
    await vi.advanceTimersByTimeAsync(VERSION_DEADLINE_MS - 1);
    expect(children[0]?.signals).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(children[0]?.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(VERSION_GRACE_MS);
    expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
    await vi.advanceTimersByTimeAsync(VERSION_GRACE_MS);
    expect(await result).toBeUndefined();
  });

  it("hands the runner its own deadline, grace, and cap when the caller passes none, so the constants are the ones used", async () => {
    // The runner's default grace is also 300 ms, so timing alone cannot tell `VERSION_GRACE_MS` from that default: what the check passes is asserted.
    await check({ stdout: "2.1.150\n" }).result;
    expect(vi.mocked(runBounded)).toHaveBeenLastCalledWith(
      expect.objectContaining({ command: PROGRAM, deadlineMs: VERSION_DEADLINE_MS, graceMs: VERSION_GRACE_MS, maxOutputBytes: VERSION_MAX_BYTES }),
      ["--version"],
    );
  });

  it("caps stdout at 4096 bytes: one byte more stops the child and counts as unknown, exactly the cap is read", async () => {
    const line = "2.1.150 ";
    // The child ends on SIGTERM, so the test never waits for the grace: it is long only so that no SIGKILL can come first under load.
    const over = check({ stdout: Buffer.concat([Buffer.from(line), Buffer.alloc(VERSION_MAX_BYTES + 1 - line.length, 0x20)]), hang: true }, { graceMs: 5000 });
    expect(await over.result).toBeUndefined();
    expect(over.children[0]?.signals).toEqual(["SIGTERM"]);
    const exact = check({ stdout: Buffer.concat([Buffer.from(line), Buffer.alloc(VERSION_MAX_BYTES - line.length, 0x20)]) });
    expect(await exact.result).toBe("2.1.150");
  });

  describe("with a signal", () => {
    it("starts nothing when it is already aborted, and is undefined", async () => {
      const controller = new AbortController();
      controller.abort();
      const { result, calls } = check({ stdout: "1.2.3\n" }, { signal: controller.signal });
      expect(await result).toBeUndefined();
      expect(calls).toEqual([]);
    });

    it("stops a child that does not answer when it is aborted, SIGTERM then SIGKILL, and is undefined within the stop wait", async () => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const { result, children } = check({ hang: true, ignoreTerm: true }, { signal: controller.signal });
      await vi.advanceTimersByTimeAsync(5);
      controller.abort();
      expect(children[0]?.signals).toEqual(["SIGTERM"]);
      await vi.advanceTimersByTimeAsync(VERSION_GRACE_MS);
      expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
      await vi.advanceTimersByTimeAsync(VERSION_GRACE_MS);
      expect(await result).toBeUndefined();
      expect(2 * VERSION_GRACE_MS).toBeLessThanOrEqual(PROBE_STOP_WAIT_MS);
    });
  });

  it("guards the child while it lives and removes the handlers when it ends", async () => {
    const { result, hook } = check({ stdout: "1.2.3\n" });
    expect([...hook.live.keys()].sort()).toEqual(["SIGHUP", "SIGTERM", "exit"]);
    await result;
    expect(hook.live.size).toBe(0);
  });

  it("never lets stderr, stdout, or the program path into the result", async () => {
    const SECRET = "SECRET prompt text /Users/someone/work";
    const outcome = await check({ stderr: SECRET, stdout: `1.2.3 ${SECRET}`, code: 0 }).result;
    expect(outcome).toBe("1.2.3");
    expect(String(outcome)).not.toContain(PROGRAM);
    expect(await check({ stderr: SECRET, stdout: SECRET, code: 2 }).result).toBeUndefined();
  });
});

describe("timing constants", () => {
  it("are the specified ones: 2000 ms, two 300 ms graces, 4096 bytes", () => {
    expect(VERSION_DEADLINE_MS).toBe(2000);
    expect(VERSION_GRACE_MS).toBe(300);
    expect(VERSION_MAX_BYTES).toBe(4096);
    expect(VERSION_WORST_CASE_MS).toBe(2600);
  });

  it("keep the wait before a handoff at two grace periods and a little more, far below one check's deadline", () => {
    expect(PROBE_STOP_WAIT_MS).toBe(700);
    expect(PROBE_STOP_WAIT_MS).toBeGreaterThanOrEqual(2 * VERSION_GRACE_MS);
    expect(PROBE_STOP_WAIT_MS).toBeLessThan(VERSION_DEADLINE_MS);
  });
});
