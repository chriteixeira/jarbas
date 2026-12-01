import { describe, expect, it } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import { MCP_UNREADABLE } from "./mcp-read.js";
import { NO_PROBE, applyUpdate, failUnsettled, inventoryRows } from "./rows.js";
import type { ProbeState } from "./rows.js";

describe("applyUpdate", () => {
  it("records installed and the version separately, without touching the other providers", () => {
    let state: ProbeState = NO_PROBE;
    state = applyUpdate(state, { provider: "codex", installed: true });
    state = applyUpdate(state, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    state = applyUpdate(state, { provider: "opencode", installed: false });
    expect(state).toEqual({ codex: { installed: true, version: { state: "version", version: "0.167.2" } }, opencode: { installed: false } });
    expect(NO_PROBE).toEqual({});
  });
});

describe("the MCP result in the probe state", () => {
  it("is recorded as it arrives, next to the providers", () => {
    const state = applyUpdate(applyUpdate(NO_PROBE, { provider: "codex", installed: true }), { mcp: { state: "not-checked" } });
    expect(state).toEqual({ codex: { installed: true }, mcp: { state: "not-checked" } });
  });

  it("failUnsettled turns what is still checking into unknown versions and unreadable files, and keeps what was reported", () => {
    const failed = failUnsettled({ codex: { installed: true, version: { state: "none" } } });
    expect(failed.codex).toEqual({ installed: true, version: { state: "none" } });
    expect(failed["claude-code"]).toEqual({ version: { state: "unknown" } });
    expect(failed.mcp).toEqual(MCP_UNREADABLE);
    expect(failUnsettled({ mcp: { state: "not-checked" } }).mcp).toEqual({ state: "not-checked" });
  });
});

describe("inventoryRows", () => {
  it("has one row per provider in the fixed order, also with no entries", () => {
    const rows = inventoryRows([], NO_PROBE);
    expect(rows.map((row) => row.provider)).toEqual(["claude-code", "codex", "opencode"]);
    expect(rows.map((row) => row.sessions)).toEqual([0, 0, 0]);
    expect(rows.every((row) => row.lastUsed === undefined)).toBe(true);
  });

  describe("the Installed and Version cells", () => {
    const row = (state: ProbeState) => inventoryRows([], state)[1];

    it("are empty and `checking` before anything is known", () => {
      expect(row(NO_PROBE)).toMatchObject({ installed: "", version: "checking" });
    });

    it("say `yes` and keep `checking` once the program is found", () => {
      expect(row({ codex: { installed: true } })).toMatchObject({ installed: "yes", version: "checking" });
    });

    it("show the parsed version", () => {
      expect(row({ codex: { installed: true, version: { state: "version", version: "0.167.2" } } })).toMatchObject({ installed: "yes", version: "0.167.2" });
    });

    it("show `unknown` when the check failed", () => {
      expect(row({ codex: { installed: true, version: { state: "unknown" } } })).toMatchObject({ version: "unknown" });
    });

    it("show `not checked` without consent", () => {
      expect(row({ codex: { installed: true, version: { state: "not-checked" } } })).toMatchObject({ installed: "yes", version: "not checked" });
    });

    it("show `not found` and an empty version when the program was not found", () => {
      expect(row({ codex: { installed: false, version: { state: "none" } } })).toMatchObject({ installed: "not found", version: "" });
    });
  });

  describe("sessions and last used", () => {
    it("count the entries of the provider, missing ones excluded and archived ones included", () => {
      const rows = inventoryRows([
        entry({ provider: "codex" }),
        entry({ provider: "codex", archived: true }),
        entry({ provider: "codex", missing: true }),
        entry({ provider: "claude-code" }),
        entry({ provider: "opencode", missing: true }),
      ], NO_PROBE);
      expect(rows.map((row) => row.sessions)).toEqual([1, 2, 0]);
    });

    it("take the newest activity time, from the provider's own date, then the catalog's", () => {
      const rows = inventoryRows([
        entry({ provider: "codex", native: { updatedAt: "2026-11-17T10:00:00.000Z" } }),
        entry({ provider: "codex", native: { updatedAt: "2026-11-20T08:30:00.000Z" } }),
        entry({ provider: "codex", native: { updatedAt: "2026-11-19T23:59:00.000Z" } }),
        entry({ provider: "claude-code", native: undefined, updatedAt: "2026-11-25T12:00:00.000Z" }),
      ], NO_PROBE);
      expect(rows[1]?.lastUsed).toBe("2026-11-20T08:30:00.000Z");
      expect(rows[0]?.lastUsed).toBe("2026-11-25T12:00:00.000Z");
      expect(rows[2]?.lastUsed).toBeUndefined();
    });

    it("compare moments, not text, so a different offset cannot win by its spelling", () => {
      const rows = inventoryRows([
        entry({ provider: "codex", native: { updatedAt: "2026-11-20T10:00:00.000+05:00" } }),
        entry({ provider: "codex", native: { updatedAt: "2026-11-20T06:00:00.000Z" } }),
      ], NO_PROBE);
      expect(rows[1]?.lastUsed).toBe("2026-11-20T06:00:00.000Z");
    });

    it("ignore the time of a missing entry", () => {
      const rows = inventoryRows([
        entry({ provider: "codex", native: { updatedAt: "2026-11-17T10:00:00.000Z" } }),
        entry({ provider: "codex", missing: true, native: { updatedAt: "2026-12-01T10:00:00.000Z" } }),
      ], NO_PROBE);
      expect(rows[1]?.lastUsed).toBe("2026-11-17T10:00:00.000Z");
    });
  });
});
