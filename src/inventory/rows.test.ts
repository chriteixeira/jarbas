import { describe, expect, it } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import { MCP_UNREADABLE } from "./mcp/mcp-read.js";
import { skillsFailed } from "./skills/skills-read.js";
import { NO_PROBE, applyUpdate, failArea, failVersions, inventoryRows, restartVersions, withArea } from "./rows.js";
import type { ProbeState } from "./rows.js";

describe("applyUpdate", () => {
  it("records installed and the version separately, without touching the other providers", () => {
    let state: ProbeState = NO_PROBE;
    state = applyUpdate(state, { provider: "codex", installed: true });
    state = applyUpdate(state, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    state = applyUpdate(state, { provider: "opencode", installed: false });
    expect(state.versions).toEqual({ codex: { installed: true, version: { state: "version", version: "0.167.2" } }, opencode: { installed: false } });
    expect(NO_PROBE).toEqual({ versions: {} });
  });

  it("keeps the install method with installed, keeps it through the version, and drops it when a later run does not find the program", () => {
    let state = applyUpdate(NO_PROBE, { provider: "codex", installed: true, method: "npm" });
    state = applyUpdate(state, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    expect(inventoryRows([], state)[1]).toMatchObject({ installed: "yes", method: "npm", version: "0.167.2" });
    state = applyUpdate(restartVersions(state), { provider: "codex", installed: false });
    expect(inventoryRows([], state)[1]?.method).toBeUndefined();
  });

  it("keeps the areas' results", () => {
    const state: ProbeState = { versions: {}, mcp: { state: "not-checked" }, skills: { state: "not-checked" } };
    expect(applyUpdate(state, { provider: "codex", installed: true })).toEqual({ ...state, versions: { codex: { installed: true } } });
  });
});

describe("the area results in the probe state", () => {
  const ALL: ProbeState = { versions: { codex: { installed: true } }, mcp: { state: "not-checked" }, skills: { state: "not-checked" } };

  it("withArea sets one area's result, or (undefined) puts that area back to checking, and leaves the versions and the other area alone", () => {
    expect(withArea({ versions: { codex: { installed: true } } }, "mcp", { state: "not-checked" })).toEqual({ versions: { codex: { installed: true } }, mcp: { state: "not-checked" } });
    expect(withArea(ALL, "skills", undefined)).toEqual({ versions: { codex: { installed: true } }, mcp: { state: "not-checked" } });
    expect(withArea(ALL, "mcp", undefined)).toEqual({ versions: { codex: { installed: true } }, skills: { state: "not-checked" } });
  });

  it("failVersions turns the versions that are still checking into unknown, keeps what was reported and the areas' results, and returns the same object when nothing is left", () => {
    const failed = failVersions({ versions: { codex: { installed: true, version: { state: "none" } } }, mcp: { state: "not-checked" }, skills: { state: "not-checked" } });
    expect(failed.versions.codex).toEqual({ installed: true, version: { state: "none" } });
    expect(failed.versions["claude-code"]).toEqual({ version: { state: "unknown" } });
    expect(failed.versions.opencode).toEqual({ version: { state: "unknown" } });
    expect([failed.mcp, failed.skills]).toEqual([{ state: "not-checked" }, { state: "not-checked" }]);
    const settled: ProbeState = { versions: { "claude-code": { version: { state: "none" } }, codex: { version: { state: "none" } }, opencode: { version: { state: "none" } } } };
    expect(failVersions(settled)).toBe(settled);
  });

  it("restartVersions resets only the versions, and every area's restart or failure leaves the versions and the other area alone", () => {
    expect(restartVersions(ALL)).toEqual({ versions: {}, mcp: { state: "not-checked" }, skills: { state: "not-checked" } });
    expect(restartVersions({ versions: { codex: { installed: true } } })).toEqual({ versions: {} });
    expect(failArea({ ...ALL, mcp: undefined }, "mcp")).toEqual({ ...ALL, mcp: { state: "read", ...MCP_UNREADABLE } });
    expect(failArea({ ...ALL, skills: undefined }, "skills")).toEqual({ ...ALL, skills: { state: "read", ...skillsFailed(new Set(["claude-code", "codex"])) } });
  });

  it("failArea turns an area that is still checking into unreadable (every CLI of it), and keeps a result", () => {
    const failedSkills = failArea({ versions: {} }, "skills").skills;
    expect(failedSkills).toEqual({ state: "read", "claude-code": { state: "read", skills: [], unreadable: true }, codex: { state: "read", skills: [], unreadable: true } });
    expect(failArea({ versions: {} }, "mcp").mcp).toEqual({ state: "read", "claude-code": { state: "unreadable" }, codex: { state: "unreadable" } });
    expect(failArea(ALL, "mcp")).toBe(ALL);
    expect(failArea(ALL, "skills")).toBe(ALL);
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
      expect(row({ versions: { codex: { installed: true } } })).toMatchObject({ installed: "yes", version: "checking" });
    });

    it("show the parsed version", () => {
      expect(row({ versions: { codex: { installed: true, version: { state: "version", version: "0.167.2" } } } })).toMatchObject({ installed: "yes", version: "0.167.2" });
    });

    it("show `unknown` when the check failed", () => {
      expect(row({ versions: { codex: { installed: true, version: { state: "unknown" } } } })).toMatchObject({ version: "unknown" });
    });

    it("show `not checked` when the CLI is not checked", () => {
      expect(row({ versions: { codex: { installed: true, version: { state: "not-checked" } } } })).toMatchObject({ installed: "yes", version: "not checked" });
    });

    it("show `not found` and an empty version when the program was not found", () => {
      expect(row({ versions: { codex: { installed: false, version: { state: "none" } } } })).toMatchObject({ installed: "not found", version: "" });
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
