import { describe, expect, it } from "vitest";
import type { InventoryRow } from "../../../inventory/rows.js";
import { limitLevel } from "../../lib/limits.js";
import type { HomeLimit, HomeLimitWindow } from "../../lib/limits.js";
import { headerLine, rowSegments, tableShape, versionWidth } from "./cli-table.js";
import type { TableShape } from "./cli-table.js";
import { cellWidth } from "../../../text.js";

/** One provider's line: the parts of `rowSegments` joined, as the screen draws them. */
function rowLine(row: InventoryRow, limit: HomeLimit | undefined, shape: TableShape): string {
  const { agent, status, rest } = rowSegments(row, limit, shape);
  return agent + status + rest.map((piece) => piece.text).join("");
}

/** Home's framed Agents panel at 80 columns: 76 inside the borders, less the two columns of the row mark. */
const FRAMED_80 = 74;

const row = (overrides: Partial<InventoryRow> = {}): InventoryRow => ({ provider: "claude-code", installed: "yes", version: "2.1.341", sessions: 28, ...overrides });
const ROWS: InventoryRow[] = [row(), row({ provider: "codex", version: "0.177.1", sessions: 47 }), row({ provider: "opencode", version: "not checked", sessions: 0 })];
const window = (label: string, percent: number, reset?: string): HomeLimitWindow => ({ label, percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) });
const CLAUDE: HomeLimit = { provider: "claude-code", windows: [window("5h", 2, "15:30"), window("week", 11, "16/12")] };
const CODEX: HomeLimit = { provider: "codex", windows: [window("5h", 0, "15:30"), window("week", 2, "16/12")] };
const LIMITS = [CLAUDE, CODEX];
const limitOf = (provider: InventoryRow["provider"], limits: readonly HomeLimit[] = LIMITS): HomeLimit | undefined => limits.find((limit) => limit.provider === provider);
/** The header and every row, as drawn. */
const table = (width: number, limits: readonly HomeLimit[] = LIMITS, rows: readonly InventoryRow[] = ROWS): string[] => {
  const shape = tableShape(width, limits);
  return [headerLine(shape), ...rows.map((each) => rowLine(each, limitOf(each.provider, limits), shape))];
};

describe("CLI table", () => {
  it("draws one row per CLI with its version, sessions, and both limits with their resets at 80 columns", () => {
    expect(table(FRAMED_80)).toEqual([
      "Agent                  Version        Sessions  5h            Week",
      "Claude                 2.1.341              28  2% (15:30)    11% (16/12)",
      "Codex                  0.177.1              47  0% (15:30)    2% (16/12)",
      "OpenCode experimental  not checked           0",
    ]);
    expect(tableShape(FRAMED_80, LIMITS)).toMatchObject({ resets: true, mark: false, version: 13 });
  });

  it("drops the resets for the shares alone below 72 cells, where Version would fall under 11, and gives Version the cells they freed", () => {
    expect(tableShape(72, LIMITS)).toMatchObject({ resets: true, version: 11 });
    expect(tableShape(71, LIMITS)).toMatchObject({ resets: false, version: 20 });
    expect(table(71)).toEqual([
      "Agent                  Version               Sessions  5h    Week",
      "Claude                 2.1.341                     28  2%    11%",
      "Codex                  0.177.1                     47  0%    2%",
      "OpenCode experimental  not checked                  0",
    ]);
  });

  it("adds the resets only when every row fits them: one CLI's reset is enough to need the room, and none means shares alone", () => {
    const one: HomeLimit[] = [CLAUDE, { provider: "codex", windows: [window("5h", 0), window("week", 2)] }];
    expect(tableShape(FRAMED_80, one).resets).toBe(true);
    expect(table(FRAMED_80, one)[2]).toBe("Codex                  0.177.1              47  0%            2%");
    const none: HomeLimit[] = LIMITS.map((limit) => ({ ...limit, windows: limit.windows.map((each) => window(each.label, each.percent)) }));
    expect(tableShape(FRAMED_80, none)).toMatchObject({ resets: false, version: 20 });
  });

  it("drops the limit columns below 56 cells, before Version is cut under 11, and Version then takes what is left as without limits", () => {
    expect(tableShape(56, LIMITS)).toMatchObject({ columns: [{ header: "5h" }, { header: "Week" }], resets: false, version: 11 });
    expect(tableShape(55, LIMITS)).toEqual({ width: 55, columns: [], resets: false, mark: false, version: versionWidth(55) });
    expect(table(55)).toEqual(table(55, []));
    expect(table(55)[0]).toBe("Agent                  Version               Sessions"); // Version has its whole 20 cells again.
  });

  it("draws no limit column when no CLI has limits to show, and gives Version what is left, up to 20 cells", () => {
    expect(table(FRAMED_80, [])).toEqual([
      "Agent                  Version               Sessions",
      "Claude                 2.1.341                     28",
      "Codex                  0.177.1                     47",
      "OpenCode experimental  not checked                  0",
    ]);
    expect([200, 74, 53, 50, 44, 33, 10].map(versionWidth)).toEqual([20, 20, 20, 17, 11, 0, 0]);
  });

  it("leaves the limit cells of a CLI without limits empty, and draws a limit column only for a window some CLI has", () => {
    const shape = tableShape(FRAMED_80, LIMITS);
    expect(rowSegments(ROWS[2] as InventoryRow, undefined, shape).rest.map((piece) => piece.text).join("")).toBe("  not checked           0");
    const fiveHoursOnly: HomeLimit[] = [{ provider: "codex", windows: [window("5h", 42, "15:30")] }];
    expect(table(FRAMED_80, fiveHoursOnly).slice(0, 3)).toEqual([
      "Agent                  Version               Sessions  5h",
      "Claude                 2.1.341                     28",
      "Codex                  0.177.1                     47  42% (15:30)",
    ]);
  });

  it("puts a red `!` after the last limit cell of a CLI whose refresh failed, keeping its shares, and keeps that room in every row", () => {
    const failed: HomeLimit[] = [CLAUDE, { ...CODEX, failed: "11:40" }];
    expect(tableShape(FRAMED_80, failed)).toMatchObject({ resets: true, mark: true, version: 11 });
    expect(table(FRAMED_80, failed)).toEqual([
      "Agent                  Version      Sessions  5h            Week",
      "Claude                 2.1.341            28  2% (15:30)    11% (16/12)",
      "Codex                  0.177.1            47  0% (15:30)    2% (16/12)   !",
      "OpenCode experimental  not checked         0",
    ]);
    expect(rowSegments(ROWS[1] as InventoryRow, failed[1], tableShape(FRAMED_80, failed)).rest.at(-1)).toEqual({ text: "!", failed: true });
    expect(table(60, failed)[2]).toBe("Codex                  0.177.1              47  0%    2%   !");
    const fiveHoursOnly: HomeLimit[] = [{ provider: "codex", failed: "11:40", windows: [window("5h", 42)] }];
    expect(table(FRAMED_80, fiveHoursOnly)[2]).toBe("Codex                  0.177.1                     47  42%  !");
    expect(tableShape(73, failed)).toMatchObject({ resets: false, mark: true });
    expect(tableShape(57, failed).columns).toEqual([]);
  });

  it.each<[number, "low" | "high" | "critical"]>([[79, "low"], [80, "high"], [94, "high"], [95, "critical"]])("gives a share of %i%% its level (%s), for the colour, and writes the percent", (percent, level) => {
    const limit: HomeLimit = { provider: "codex", windows: [window("5h", percent), window("week", percent)] };
    const { rest } = rowSegments(ROWS[1] as InventoryRow, limit, tableShape(FRAMED_80, [limit]));
    expect(rest.filter((piece) => piece.level !== undefined)).toEqual([{ text: `${String(percent)}%`, level }, { text: `${String(percent)}%`, level }]);
    expect(rest.filter((piece) => piece.level === undefined && piece.failed === undefined).every((piece) => !piece.text.includes("%"))).toBe(true);
  });

  describe("the Version cell", () => {
    const shape = tableShape(FRAMED_80, []);
    const version = (overrides: Partial<InventoryRow>): string => rowLine(row(overrides), undefined, shape).slice(23, 43).trimEnd();

    it.each<[string, Partial<InventoryRow>, string]>([
      ["detection has not answered: the check is pending", { installed: "", version: "checking" }, "checking"],
      ["detection did not answer before the checks ended", { installed: "", version: "unknown" }, "unknown"],
      ["found, with its version", { installed: "yes", version: "2.1.341" }, "2.1.341"],
      ["found, but its CLI is unchecked", { installed: "yes", version: "not checked" }, "not checked"],
      ["found, but the version check failed", { installed: "yes", version: "unknown" }, "unknown"],
      ["found, and the check still runs", { installed: "yes", version: "checking" }, "checking"],
      ["not found: the Installed column's text", { installed: "not found", version: "" }, "not found"],
    ])("shows %s", (_name, overrides, expected) => {
      expect(version(overrides)).toBe(expected);
    });

    it("cuts a version that is too long for its column, and makes every text printable", () => {
      expect(rowLine(row({ version: "2.1.150-beta.1234567890.abcdef" }), undefined, shape)).toContain("2.1.150-beta.123456…");
      expect(rowLine(row({ version: "0.168.0-alpha.12" }), CLAUDE, tableShape(FRAMED_80, LIMITS))).toContain("0.168.0-alph… ");
      expect(rowLine(row({ version: "1\u001B[31m.2" }), undefined, shape)).not.toContain("\u001B");
    });
  });

  it("draws the Agent column with the list's labels, and the status word of an experimental provider next to its label, so the columns still line up", () => {
    const shape = tableShape(FRAMED_80, LIMITS);
    expect(rowSegments(row(), CLAUDE, shape)).toMatchObject({ agent: "Claude  ", status: " ".repeat(13) });
    expect(rowSegments(ROWS[2] as InventoryRow, undefined, shape)).toMatchObject({ agent: "OpenCode", status: " experimental" });
  });

  it("cuts the line, never wraps it: only what is left of a cell is in its piece, and the ellipsis goes with the piece that was cut", () => {
    expect(rowSegments(ROWS[2] as InventoryRow, undefined, tableShape(4, LIMITS))).toEqual({ agent: "Ope…", status: "", rest: [] });
    expect(rowSegments(ROWS[2] as InventoryRow, undefined, tableShape(12, LIMITS))).toEqual({ agent: "OpenCode", status: " ex…", rest: [] });
    expect(rowSegments(row(), CLAUDE, tableShape(0, LIMITS))).toEqual({ agent: "", status: "", rest: [] });
    expect(rowLine(row(), CLAUDE, { ...tableShape(FRAMED_80, LIMITS), width: 54 })).toBe("Claude                 2.1.341              28  2% (1…");
  });

  it("never takes more than the width, at every width from 0 to 120, with resets, a failed refresh, and a long version", () => {
    const failed: HomeLimit[] = [{ ...CLAUDE, windows: [window("5h", 100, "23:59"), window("week", 100, "30/12")] }, { ...CODEX, failed: "23:59" }];
    const rows = [row({ version: "0.168.0-alpha.12-and-more" }), ...ROWS.slice(1)];
    for (let width = 0; width <= 120; width += 1) {
      for (const limits of [failed, LIMITS, []]) {
        for (const line of table(width, limits, rows)) expect(cellWidth(line), `${String(width)}: ${line}`).toBeLessThanOrEqual(width);
      }
    }
  });
});
