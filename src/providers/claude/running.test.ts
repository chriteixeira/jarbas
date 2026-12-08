import { afterEach, describe, expect, it, vi } from "vitest";
import { errnoError, scriptedOpencode } from "../../../test/fake-opencode.js";
import type { Reply } from "../../../test/fake-opencode.js";
import { PROBE_STOP_WAIT_MS } from "../../inventory/check.js";
import { runBounded } from "../../process/run-bounded.js";
import { AGENTS_DEADLINE_MS, AGENTS_GRACE_MS, AGENTS_MAX_BYTES, parseRunning, readClaudeRunning } from "./running.js";
import type { ClaudeRunningOptions } from "./running.js";

// Calls through to the real runner; only records what the read hands it.
vi.mock("../../process/run-bounded.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../process/run-bounded.js")>();
  return { ...actual, runBounded: vi.fn(actual.runBounded) };
});

const PROGRAM = "/opt/jarbas-test/bin/claude";
const ID_A = "0b9c4a52-6f1e-4c43-9a3e-1f2d3c4b5a69";
const ID_B = "7d1e2f30-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const SECRET_CWD = "/Users/someone/secret-project";
const SECRET_NAME = "SECRET session name about a prompt";

/** One element as `claude agents --json` prints it for an interactive session, with the fields Jarbas drops. */
function element(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { cwd: SECRET_CWD, kind: "interactive", name: SECRET_NAME, pid: 4242, sessionId: ID_A, startedAt: 1_795_728_882_140, status: "idle", ...overrides };
}

/** A hook that records the guard's handlers. */
function fakeHook() {
  const live = new Map<string, () => void>();
  return {
    live,
    once: (event: string, listener: () => void) => { live.set(event, listener); },
    off: (event: string, listener: () => void) => { if (live.get(event) === listener) live.delete(event); },
  };
}

function read(reply: Reply, overrides: ClaudeRunningOptions = {}) {
  const fake = scriptedOpencode(() => reply);
  const hook = fakeHook();
  const result = readClaudeRunning(PROGRAM, { spawnProcess: fake.spawnProcess, processHook: hook, ...overrides });
  return { ...fake, hook, result };
}

afterEach(() => { vi.useRealTimers(); });

describe("parseRunning", () => {
  it("keeps the session ID, the process ID, and the status of each element, and nothing else", () => {
    const result = parseRunning(JSON.stringify([element(), element({ sessionId: ID_B, pid: 77, status: "busy", kind: "background", id: "bg-1", state: "working" })]));
    expect(result).toEqual([
      { provider: "claude-code", nativeId: ID_A, pid: 4242, status: "idle" },
      { provider: "claude-code", nativeId: ID_B, pid: 77, status: "busy" },
    ]);
    for (const session of result) expect(Object.keys(session).sort()).toEqual(["nativeId", "pid", "provider", "status"]);
    const text = JSON.stringify(result);
    for (const dropped of [SECRET_CWD, SECRET_NAME, "interactive", "background", "startedAt", "working", "bg-1"]) expect(text).not.toContain(dropped);
  });

  it("reads waiting too", () => {
    expect(parseRunning(JSON.stringify([element({ status: "waiting" })]))).toEqual([{ provider: "claude-code", nativeId: ID_A, pid: 4242, status: "waiting" }]);
  });

  it.each([
    ["a background session that ended (no pid, no status)", { kind: "background", id: "bg-2", state: "done", pid: undefined, status: undefined }],
    ["no status", { status: undefined }],
    ["no pid", { pid: undefined }],
    ["an unknown status", { status: "sleeping" }],
    ["a status in another case", { status: "Idle" }],
    ["a status that is not a string", { status: 1 }],
    ["a pid of 0", { pid: 0 }],
    ["a negative pid", { pid: -5 }],
    ["a pid that is not an integer", { pid: 12.5 }],
    ["a pid past the safe integers", { pid: Number.MAX_SAFE_INTEGER + 2 }],
    ["a pid as a string", { pid: "4242" }],
    ["an ID that is not a UUID", { sessionId: "../../etc/passwd" }],
    ["an ID with a leading dash", { sessionId: "-0b9c4a52-6f1e-4c43-9a3e-1f2d3c4b5a6" }],
    ["an OpenCode ID", { sessionId: "ses_abc123" }],
    ["no ID", { sessionId: undefined }],
  ])("skips an element with %s, and keeps the good one next to it", (_name, overrides) => {
    expect(parseRunning(JSON.stringify([element(overrides), element({ sessionId: ID_B })]))).toEqual([{ provider: "claude-code", nativeId: ID_B, pid: 4242, status: "idle" }]);
  });

  it.each([
    ["an element that is not an object", "[1, \"two\", null, []]"],
    ["an empty array", "[]"],
    ["an object", JSON.stringify({ sessions: [element()] })],
    ["bad JSON", "[{\"sessionId\":"],
    ["text", "Unknown command: agents\n"],
    ["nothing", ""],
    ["null", "null"],
  ])("reads %s as no running session", (_name, stdout) => {
    expect(parseRunning(stdout)).toEqual([]);
  });
});

describe("readClaudeRunning", () => {
  it("starts the given path with exactly agents --json and returns the parsed sessions", async () => {
    const { result, calls } = read({ stdout: JSON.stringify([element()]) });
    expect(await result).toEqual([{ provider: "claude-code", nativeId: ID_A, pid: 4242, status: "idle" }]);
    expect(calls).toEqual([{ command: PROGRAM, args: ["agents", "--json"] }]);
  });

  it("hands the runner its own deadline, grace, and cap", async () => {
    await read({ stdout: "[]" }).result;
    expect(vi.mocked(runBounded)).toHaveBeenLastCalledWith(
      expect.objectContaining({ command: PROGRAM, deadlineMs: AGENTS_DEADLINE_MS, graceMs: AGENTS_GRACE_MS, maxOutputBytes: AGENTS_MAX_BYTES }),
      ["agents", "--json"],
    );
  });

  it("is empty, silently, on a non-zero exit (an old Claude Code without the command), even with a good array on stdout", async () => {
    expect(await read({ stdout: JSON.stringify([element()]), stderr: "error: unknown command 'agents'", code: 1 }).result).toEqual([]);
  });

  it("is empty, never a throw, when the program cannot be started", async () => {
    expect(await read({ throws: errnoError("ENOENT") }).result).toEqual([]);
    expect(await read({ throws: errnoError("EACCES") }).result).toEqual([]);
    expect(await read({ error: errnoError("ENOEXEC") }).result).toEqual([]);
  });

  it("is empty for bad JSON", async () => {
    expect(await read({ stdout: "{not json" }).result).toEqual([]);
  });

  it("stops a child that does not answer: SIGTERM at the deadline, SIGKILL one grace later, and the result is empty", async () => {
    vi.useFakeTimers();
    const { result, children } = read({ hang: true, ignoreTerm: true });
    await vi.advanceTimersByTimeAsync(AGENTS_DEADLINE_MS - 1);
    expect(children[0]?.signals).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(children[0]?.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(AGENTS_GRACE_MS);
    expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
    await vi.advanceTimersByTimeAsync(AGENTS_GRACE_MS);
    expect(await result).toEqual([]);
  });

  it("caps stdout: one byte past the cap stops the child and is empty, exactly the cap is read", async () => {
    const good = JSON.stringify([element()]);
    const over = read({ stdout: Buffer.concat([Buffer.from(good), Buffer.alloc(AGENTS_MAX_BYTES + 1 - good.length, 0x20)]), hang: true }, { graceMs: 20 });
    expect(await over.result).toEqual([]);
    expect(over.children[0]?.signals).toEqual(["SIGTERM"]);
    const exact = read({ stdout: Buffer.concat([Buffer.from(good), Buffer.alloc(AGENTS_MAX_BYTES - good.length, 0x20)]) });
    expect(await exact.result).toHaveLength(1);
  });

  describe("with a signal", () => {
    it("starts nothing when it is already aborted, and is empty", async () => {
      const controller = new AbortController();
      controller.abort();
      const { result, calls } = read({ stdout: JSON.stringify([element()]) }, { signal: controller.signal });
      expect(await result).toEqual([]);
      expect(calls).toEqual([]);
    });

    it("stops a live child when it is aborted, SIGTERM then SIGKILL, and is empty", async () => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const { result, children } = read({ hang: true, ignoreTerm: true }, { signal: controller.signal });
      await vi.advanceTimersByTimeAsync(5);
      controller.abort();
      expect(children[0]?.signals).toEqual(["SIGTERM"]);
      await vi.advanceTimersByTimeAsync(AGENTS_GRACE_MS);
      expect(children[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
      await vi.advanceTimersByTimeAsync(AGENTS_GRACE_MS);
      expect(await result).toEqual([]);
    });
  });

  it("guards the child while it lives and removes the handlers when it ends", async () => {
    const { result, hook } = read({ stdout: "[]" });
    expect([...hook.live.keys()].sort()).toEqual(["SIGHUP", "SIGTERM", "exit"]);
    await result;
    expect(hook.live.size).toBe(0);
  });

  it("never lets stderr, the dropped fields, or the program path into the result", async () => {
    const stderr = `SECRET stderr ${SECRET_CWD}`;
    const text = JSON.stringify(await read({ stderr, stdout: JSON.stringify([element()]) }).result);
    for (const secret of [stderr, SECRET_CWD, SECRET_NAME, PROGRAM]) expect(text).not.toContain(secret);
  });
});

describe("timing constants", () => {
  it("are the specified ones: 5000 ms, two 300 ms graces, 256 KiB", () => {
    expect(AGENTS_DEADLINE_MS).toBe(5000);
    expect(AGENTS_GRACE_MS).toBe(300);
    expect(AGENTS_MAX_BYTES).toBe(256 * 1024);
  });

  it("let an aborted read end within the wait before a handoff: its two grace periods fit in the runner's stop wait", () => {
    expect(2 * AGENTS_GRACE_MS).toBeLessThanOrEqual(PROBE_STOP_WAIT_MS);
  });
});
