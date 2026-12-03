import { describe, expect, it } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import { MCP_UNREADABLE } from "./mcp-read.js";
import { SKILLS_UNREADABLE } from "./skills-read.js";
import { NO_PROBE, applyUpdate, failMcp, failSkills, failVersions, inventoryRows, restartMcp, restartSkills, restartVersions } from "./rows.js";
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

  it("failVersions turns the versions that are still checking into unknown, keeps what was reported and the MCP result, and returns the same object when nothing is left", () => {
    const failed = failVersions({ codex: { installed: true, version: { state: "none" } }, mcp: { state: "not-checked" } });
    expect(failed.codex).toEqual({ installed: true, version: { state: "none" } });
    expect(failed["claude-code"]).toEqual({ version: { state: "unknown" } });
    expect(failed.opencode).toEqual({ version: { state: "unknown" } });
    expect(failed.mcp).toEqual({ state: "not-checked" });
    const settled: ProbeState = { "claude-code": { version: { state: "none" } }, codex: { version: { state: "none" } }, opencode: { version: { state: "none" } } };
    expect(failVersions(settled)).toBe(settled);
  });

  it("failMcp turns a block that is still checking into unreadable, and keeps a result and the providers", () => {
    expect(failMcp({ codex: { installed: true } })).toEqual({ codex: { installed: true }, mcp: MCP_UNREADABLE });
    const read: ProbeState = { mcp: { state: "not-checked" } };
    expect(failMcp(read)).toBe(read);
  });

  it("restartVersions and restartMcp reset only their own part", () => {
    const state: ProbeState = { codex: { installed: true, version: { state: "unknown" } }, mcp: { state: "not-checked" } };
    expect(restartVersions(state)).toEqual({ mcp: { state: "not-checked" } });
    expect(restartVersions({ codex: { installed: true } })).toEqual({});
    expect(restartMcp(state)).toEqual({ codex: { installed: true, version: { state: "unknown" } } });
  });
});

describe("the skills result in the probe state", () => {
  const ALL: ProbeState = { codex: { installed: true }, mcp: { state: "not-checked" }, skills: { state: "not-checked" } };

  it("is recorded as it arrives, next to the providers and the MCP result", () => {
    expect(applyUpdate({ codex: { installed: true }, mcp: { state: "not-checked" } }, { skills: { state: "not-checked" } })).toEqual(ALL);
  });

  it("failSkills turns an area that is still checking into unreadable, and keeps a result and everything else", () => {
    expect(failSkills({ codex: { installed: true } })).toEqual({ codex: { installed: true }, skills: SKILLS_UNREADABLE });
    expect(failSkills(ALL)).toBe(ALL);
  });

  it("every restart and every failure leaves the skills result and the other blocks alone, and resets only its own part", () => {
    expect(restartSkills(ALL)).toEqual({ codex: { installed: true }, mcp: { state: "not-checked" } });
    expect(restartMcp(ALL)).toEqual({ codex: { installed: true }, skills: { state: "not-checked" } });
    expect(restartVersions(ALL)).toEqual({ mcp: { state: "not-checked" }, skills: { state: "not-checked" } });
    expect(failVersions({ ...ALL, "claude-code": { version: { state: "none" } }, codex: { version: { state: "none" } }, opencode: { version: { state: "none" } } }).skills).toEqual({ state: "not-checked" });
    expect(failMcp(ALL)).toBe(ALL);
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

    it("show `not checked` when the CLI is not checked", () => {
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
