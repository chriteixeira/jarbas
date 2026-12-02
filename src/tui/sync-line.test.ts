import { describe, expect, it } from "vitest";
import { SYNC_TEXTS, syncLine, syncState } from "./sync-line.js";

describe("syncState", () => {
  it("is finished, with the time and the number of notices, after a sync that ran", () => {
    expect(syncState({ kind: "finished", at: "2026-12-01T10:05:00.000Z" }, ["a", "b"])).toEqual({ kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 2 });
  });

  it("is the one fixed notice text after a sync that could not run", () => {
    expect(syncState({ kind: "skipped" }, ["Sync skipped: the catalog or config is locked. Run mirante sync to see why."])).toEqual({ kind: "skipped", text: "Sync skipped: the catalog or config is locked. Run mirante sync to see why." });
    expect(syncState({ kind: "skipped" }, [])).toEqual({ kind: "skipped", text: SYNC_TEXTS.skipped });
  });

  it("keeps manual and nothing, and says nothing ran when the data carries no outcome", () => {
    expect(syncState({ kind: "manual" }, [])).toEqual({ kind: "manual" });
    expect(syncState({ kind: "nothing" }, [])).toEqual({ kind: "nothing" });
    expect(syncState(undefined, ["x"])).toEqual({ kind: "nothing" });
  });
});

describe("syncLine", () => {
  it.each([
    ["running", { kind: "running" } as const, "Sync: running"],
    ["manual mode", { kind: "manual" } as const, "Sync: manual (press r)"],
    ["no provider to sync", { kind: "nothing" } as const, "Sync: nothing to sync"],
    ["finished, no notices", { kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 0 } as const, "Sync: finished at 10:05"],
    ["finished, one notice", { kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 1 } as const, "Sync: finished at 10:05 (1 notice)"],
    ["finished, notices", { kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 3 } as const, "Sync: finished at 10:05 (3 notices)"],
    ["finished, a time that cannot be read", { kind: "finished", at: "garbage", notices: 0 } as const, "Sync: finished"],
    ["skipped", { kind: "skipped", text: "Sync skipped: the catalog or config could not be used. Run mirante sync." } as const, "Sync skipped: the catalog or config could not be used. Run mirante sync."],
  ])("says %s", (_name, state, text) => {
    expect(syncLine(state, "UTC")).toBe(text);
  });

  it("shows the time of the zone it is given", () => {
    expect(syncLine({ kind: "finished", at: "2026-12-01T02:05:00.000Z", notices: 0 }, "America/Sao_Paulo")).toBe("Sync: finished at 23:05");
  });
});
