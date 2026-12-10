import { describe, expect, it } from "vitest";
import type { InventoryRow } from "../../../inventory/rows.js";
import { headerLine, rowSegments, versionWidth } from "./cli-table.js";
import { cellWidth } from "../../../text.js";

/** One provider's line: the three segments of `rowSegments` joined, as the screen draws them. The date is in `timeZone`. */
function rowLine(row: InventoryRow, width: number, timeZone?: string): string {
  const { agent, status, rest } = rowSegments(row, width, timeZone);
  return agent + status + rest;
}

const row = (overrides: Partial<InventoryRow> = {}): InventoryRow => ({
  provider: "claude-code", installed: "yes", version: "2.1.150", sessions: 12, lastUsed: "2026-11-20T08:30:00.000Z", ...overrides,
});

describe("CLI table", () => {
  it("draws the header and a row in aligned columns at 76 cells", () => {
    expect(headerLine(76)).toBe("Agent                  Installed  Version           Sessions  Last used");
    expect(rowLine(row(), 76, "UTC")).toBe("Claude                 yes        2.1.150                 12  20/11/26 08:30");
  });

  it("draws the Agent column with the list's labels, and the status word of an experimental provider next to its label, so the columns still line up", () => {
    expect(rowLine(row({ provider: "codex" }), 76, "UTC")).toMatch(/^Codex {18}yes /);
    expect(rowLine(row({ provider: "opencode" }), 76, "UTC")).toMatch(/^OpenCode experimental {2}yes /);
    expect(rowLine(row({ provider: "opencode" }), 76, "UTC").indexOf("yes")).toBe(rowLine(row(), 76, "UTC").indexOf("yes"));
  });

  it("leaves the empty cells empty: a missing last use, a missing version, a pending install", () => {
    expect(rowLine(row({ installed: "", version: "checking", sessions: 0, lastUsed: undefined }), 76, "UTC")).toBe(`${"Claude".padEnd(23)}${"".padEnd(11)}${"checking".padEnd(18)}${"0".padStart(8)}`);
    expect(rowLine(row({ installed: "not found", version: "", sessions: 0, lastUsed: undefined }), 76, "UTC")).toBe(`${"Claude".padEnd(23)}${"not found".padEnd(11)}${"".padEnd(18)}${"0".padStart(8)}`);
  });

  it("shows the last use in the given time zone", () => {
    expect(rowLine(row({ lastUsed: "2026-11-20T23:30:00.000Z" }), 76, "Asia/Tokyo")).toContain("21/11/26 08:30");
  });

  it("gives the Version column what is left, up to 20 cells", () => {
    expect(versionWidth(200)).toBe(20);
    expect(versionWidth(80)).toBe(20);
    expect(versionWidth(76)).toBe(16); // The widest real version, 0.168.0-alpha.12, still fits whole: Home's panel at 82 columns, less the row mark.
    expect(versionWidth(74)).toBe(14); // Home's panel at 80 columns, less the row mark: a release such as 2.1.150 is whole, that pre-release is cut.
    expect(versionWidth(70)).toBe(10);
    expect(versionWidth(60)).toBe(0);
    expect(versionWidth(10)).toBe(0);
  });

  it("cuts a version that is too long for its column", () => {
    expect(rowLine(row({ version: "2.1.150-beta.1234567890.abcdef" }), 76, "UTC")).toContain("2.1.150-beta.12…");
    expect(rowLine(row({ version: "0.168.0-alpha.12" }), 76, "UTC")).toContain("0.168.0-alpha.12 ");
  });

  it.each([0, 1, 5, 20, 40, 47, 50, 60, 70, 76, 100])("never takes more than %i cells, so a line never wraps", (width) => {
    expect(cellWidth(headerLine(width))).toBeLessThanOrEqual(width);
    expect(cellWidth(rowLine(row({ version: "not checked", provider: "opencode" }), width, "UTC"))).toBeLessThanOrEqual(width);
  });

  it("splits a row into the agent label, the status word, and the rest, which together are the line", () => {
    const parts = rowSegments(row(), 76, "UTC");
    expect(parts.agent).toBe("Claude  ");
    expect(parts.status).toBe(" ".repeat(13));
    expect(parts.agent + parts.status + parts.rest).toBe(rowLine(row(), 76, "UTC"));
    expect(parts.rest.startsWith("  yes ")).toBe(true);
    expect(rowSegments(row({ provider: "opencode" }), 76, "UTC")).toMatchObject({ agent: "OpenCode", status: " experimental" });
  });

  it("cuts the Agent cell with the line: only what is left of it is in the first piece", () => {
    expect(rowSegments(row({ provider: "opencode" }), 4, "UTC")).toEqual({ agent: "Ope…", status: "", rest: "" });
    expect(rowSegments(row({ provider: "opencode" }), 12, "UTC")).toEqual({ agent: "OpenCode", status: " ex…", rest: "" });
    expect(rowSegments(row(), 0, "UTC")).toEqual({ agent: "", status: "", rest: "" });
  });

  it("makes every text printable", () => {
    expect(rowLine(row({ version: "1\u001B[31m.2" }), 76, "UTC")).not.toContain("\u001B");
  });
});
