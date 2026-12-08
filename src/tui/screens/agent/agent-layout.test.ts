import { describe, expect, it } from "vitest";
import { BAR_CELLS, agentLayout, labelWidth, overviewLine } from "./agent-layout.js";
import type { AgentLayout } from "./agent-layout.js";
import type { OverviewLine } from "./agent-overview.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { cellWidth } from "../../../text.js";

/** Lines a layout takes: the title line is the top border when framed, and the blank under it is the bottom border. */
const used = (layout: AgentLayout): number => Number(layout.hints) + Number(layout.alert) + Number(layout.note) + layout.lines + Number(layout.title) + Number(layout.gap) + Number(layout.framed);

describe("agentLayout", () => {
  it("adds the parts in order as the height grows: the hint, the note, the first line, the title, the other lines, and last the line that closes the title (the frame)", () => {
    const at = (height: number): AgentLayout => agentLayout(height, 80, { lines: 6, note: true });
    expect(at(0)).toEqual({ hints: false, alert: false, note: false, lines: 0, title: false, gap: false, framed: false });
    expect(at(1)).toEqual({ hints: true, alert: false, note: false, lines: 0, title: false, gap: false, framed: false });
    expect(at(2)).toMatchObject({ note: true, lines: 0 });
    expect(at(3)).toMatchObject({ lines: 1, title: false });
    expect(at(4)).toMatchObject({ lines: 1, title: true });
    expect(at(5)).toMatchObject({ lines: 2 });
    expect(at(9)).toEqual({ hints: true, alert: false, note: true, lines: 6, title: true, gap: false, framed: false });
    expect(at(10)).toEqual({ hints: true, alert: false, note: true, lines: 6, title: true, gap: false, framed: true }); // The frame takes the title line and one more.
    expect(at(24)).toEqual(at(10));
  });

  it("adds the alert right after the hint, before the note and the lines, so a failed read is said first", () => {
    const at = (height: number): AgentLayout => agentLayout(height, 80, { lines: 8, note: false, alert: true });
    expect(at(1)).toMatchObject({ hints: true, alert: false, lines: 0 });
    expect(at(2)).toMatchObject({ hints: true, alert: true, lines: 0 });
    expect(at(3)).toMatchObject({ alert: true, lines: 1, title: false });
    expect(at(12)).toEqual({ hints: true, alert: true, note: false, lines: 8, title: true, gap: false, framed: true });
    expect(agentLayout(24, 80, { lines: 8, note: false })).toMatchObject({ alert: false }); // No alert to draw.
  });

  it("is the unframed drawing (the title, a blank line, the lines) below the width the border needs, at every height", () => {
    expect(agentLayout(24, MIN_FRAMED_WIDTH - 1, { lines: 6, note: false })).toEqual({ hints: true, alert: false, note: false, lines: 6, title: true, gap: true, framed: false });
    expect(agentLayout(24, MIN_FRAMED_WIDTH, { lines: 6, note: false })).toMatchObject({ gap: false, framed: true });
    expect(agentLayout(7, 20, { lines: 2, note: true })).toEqual({ hints: true, alert: false, note: true, lines: 2, title: true, gap: true, framed: false });
  });

  it("never uses more lines than it has, and never hides at a greater height what it shows at a smaller one", () => {
    for (const width of [80, MIN_FRAMED_WIDTH, MIN_FRAMED_WIDTH - 1, 20]) {
      for (const size of [{ lines: 6, note: false }, { lines: 2, note: true }, { lines: 5, note: false }, { lines: 4, note: false, alert: true }, { lines: 10, note: false, alert: true }]) {
        let before = agentLayout(0, width, size);
        for (let height = 0; height <= 30; height += 1) {
          const layout = agentLayout(height, width, size);
          const name = `${String(width)} x ${String(height)}`;
          expect(used(layout), name).toBeLessThanOrEqual(height);
          expect(layout.lines, name).toBeGreaterThanOrEqual(before.lines);
          for (const part of ["hints", "alert", "note", "title"] as const) if (before[part]) expect(layout[part], `${name} ${part}`).toBe(true);
          if (before.framed || before.gap) expect(layout.framed || layout.gap, name).toBe(true);
          before = layout;
        }
      }
    }
  });

  it("takes a height that is not a whole number of lines, or less than none, as the lines it can use", () => {
    expect(agentLayout(Number.NaN, 80, { lines: 6, note: false })).toEqual(agentLayout(0, 80, { lines: 6, note: false }));
    expect(agentLayout(-3, 80, { lines: 6, note: false })).toEqual(agentLayout(0, 80, { lines: 6, note: false }));
    expect(agentLayout(9.7, 80, { lines: 6, note: false })).toEqual(agentLayout(9, 80, { lines: 6, note: false }));
  });
});

describe("overviewLine", () => {
  const INSTALLED: OverviewLine = { field: "installed", label: "Installed", value: "yes, native installer" };
  const mcp: OverviewLine = { field: "mcp", label: "MCP servers", value: "off (turn on Read MCP servers in Settings)" };

  it("pads the label to the widest label and two spaces, so the values line up", () => {
    expect(labelWidth([INSTALLED, mcp])).toBe(11);
    expect(overviewLine(INSTALLED, 11, 76)).toEqual({ label: "Installed    ", value: "yes, native installer" });
  });

  it("cuts the value first and then the label, never wider than the width, and never wraps", () => {
    expect(overviewLine(mcp, 11, 30)).toEqual({ label: "MCP servers  ", value: "off (turn on Rea…" });
    expect(overviewLine(mcp, 11, 13)).toEqual({ label: "MCP servers  ", value: "" });
    expect(overviewLine(mcp, 11, 6)).toEqual({ label: "MCP s…", value: "" });
    expect(overviewLine(mcp, 11, 0)).toEqual({ label: "", value: "" });
    for (let width = 0; width <= 80; width += 1) {
      const { label, value } = overviewLine(mcp, 11, width);
      expect(cellWidth(label + value), String(width)).toBeLessThanOrEqual(width);
    }
  });

  const limit: OverviewLine = { field: "primary", label: "5-hour", value: "42% used, resets 16:30", limit: { percent: 42, level: "low", reset: "16:30" } };

  it("draws a usage limit as a 20-cell bar, filled to the rounded share, two spaces, and the text", () => {
    const drawn = overviewLine(limit, 11, 76);
    expect(drawn).toEqual({ label: "5-hour       ", bar: { used: "█".repeat(8), rest: "░".repeat(12) }, value: "  42% used, resets 16:30" });
    expect(cellWidth(drawn.bar ? drawn.bar.used + drawn.bar.rest : "")).toBe(BAR_CELLS);
    for (const [percent, used] of [[0, 0], [2, 0], [3, 1], [97, 19], [98, 20], [100, 20]] as const) {
      expect(overviewLine({ ...limit, limit: { percent, level: "low" } }, 11, 76).bar?.used, String(percent)).toBe("█".repeat(used));
    }
  });

  it("drops the bar first when the width is short, then the reset time, and only then cuts the rest; never wider than the width", () => {
    const full = 13 + BAR_CELLS + 2 + "42% used, resets 16:30".length;
    expect(overviewLine(limit, 11, full).bar).toBeDefined();
    expect(overviewLine(limit, 11, full - 1)).toEqual({ label: "5-hour       ", value: "42% used, resets 16:30" });
    expect(overviewLine(limit, 11, 13 + 22)).toEqual({ label: "5-hour       ", value: "42% used, resets 16:30" });
    expect(overviewLine(limit, 11, 13 + 21)).toEqual({ label: "5-hour       ", value: "42% used" });
    expect(overviewLine(limit, 11, 13 + 5)).toEqual({ label: "5-hour       ", value: "42% …" });
    for (let width = 0; width <= 80; width += 1) {
      const { label, bar, value } = overviewLine(limit, 11, width);
      expect(cellWidth(label + (bar ? bar.used + bar.rest : "") + value), String(width)).toBeLessThanOrEqual(width);
    }
  });
});
