import { describe, expect, it } from "vitest";
import { entry } from "../../../test/tui-fixtures.js";
import type { RunningSession, RunningStatus } from "../../providers/running.js";
import { runningByEntry } from "./running.js";

const running = (nativeId: string, status: RunningStatus, overrides: Partial<RunningSession> = {}): RunningSession => ({ provider: "claude-code", nativeId, pid: 100, status, ...overrides });

describe("runningByEntry", () => {
  it("matches a running session to its catalog entry by provider and native ID, and leaves the others out", () => {
    const a = entry();
    const b = entry();
    const marks = runningByEntry([a, b], [running(a.nativeSessionId, "busy")]);
    expect([...marks]).toEqual([[a.id, "busy"]]);
  });

  it("ignores a running session that is not in the catalog", () => {
    const a = entry();
    expect(runningByEntry([a], [running("0b9c4a52-6f1e-4c43-9a3e-1f2d3c4b5a69", "idle")]).size).toBe(0);
  });

  it("does not match an entry of another provider with the same native ID", () => {
    const codex = entry({ provider: "codex" });
    expect(runningByEntry([codex], [running(codex.nativeSessionId, "idle")]).size).toBe(0);
  });

  it("leaves a missing entry out, so the list and Home's count agree with the sessions they show", () => {
    const gone = entry({ missing: true });
    expect(runningByEntry([gone], [running(gone.nativeSessionId, "idle")]).size).toBe(0);
  });

  it("keeps an archived entry: the list shows both marks when archived ones are shown", () => {
    const archived = entry({ archived: true });
    expect(runningByEntry([archived], [running(archived.nativeSessionId, "waiting")]).get(archived.id)).toBe("waiting");
  });

  it.each<[RunningStatus[], RunningStatus]>([
    [["idle", "busy"], "busy"],
    [["busy", "idle"], "busy"],
    [["busy", "waiting"], "waiting"],
    [["waiting", "busy"], "waiting"],
    [["idle", "waiting", "busy"], "waiting"],
    [["idle", "idle"], "idle"],
  ])("prefers waiting over busy over idle when the same session is reported twice: %j is %s", (statuses, expected) => {
    const a = entry();
    expect(runningByEntry([a], statuses.map((status, index) => running(a.nativeSessionId, status, { pid: 100 + index }))).get(a.id)).toBe(expected);
  });

  it("is empty with no running session", () => {
    expect(runningByEntry([entry()], []).size).toBe(0);
  });
});
