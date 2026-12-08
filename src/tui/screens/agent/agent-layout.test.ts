import { describe, expect, it } from "vitest";
import { BAR_CELLS, agentLayout, labelWidth, overviewLine } from "./agent-layout.js";
import type { AgentLayout } from "./agent-layout.js";
import type { OverviewLine } from "./agent-overview.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { cellWidth } from "../../../text.js";

/** Lines a layout takes: the title line is the top border when framed, the blank under it the bottom border, and each panel after the first costs two more. */
const used = (layout: AgentLayout, sections: number): number => Number(layout.hints) + Number(layout.status) + Number(layout.note) + layout.lines + Number(layout.title)
  + Number(layout.gap) + Number(layout.frames !== "none") + (layout.breaks ? sections - 1 : 0) + (layout.frames === "each" ? 2 * (sections - 1) : 0);
const ORDER = { none: 0, one: 1, each: 2 } as const;

describe("agentLayout", () => {
  it("adds the parts in order as the height grows: the hint, the status line, the note, the first line, the title, the other lines, and last the frame", () => {
    const at = (height: number): AgentLayout => agentLayout(height, 80, { sections: [6], note: true });
    expect(at(0)).toEqual({ hints: false, status: false, note: false, lines: 0, title: false, gap: false, breaks: false, frames: "none" });
    expect(at(1)).toEqual({ hints: true, status: false, note: false, lines: 0, title: false, gap: false, breaks: false, frames: "none" });
    expect(at(2)).toMatchObject({ status: true, note: false, lines: 0 });
    expect(at(3)).toMatchObject({ note: true, lines: 0 });
    expect(at(4)).toMatchObject({ lines: 1, title: false });
    expect(at(5)).toMatchObject({ lines: 1, title: true });
    expect(at(6)).toMatchObject({ lines: 2 });
    expect(at(10)).toEqual({ hints: true, status: true, note: true, lines: 6, title: true, gap: false, breaks: false, frames: "none" });
    expect(at(11)).toEqual({ hints: true, status: true, note: true, lines: 6, title: true, gap: false, breaks: false, frames: "each" }); // One section: its panel takes the title line and one more.
    expect(at(24)).toEqual(at(11));
  });

  it("draws three sections in one frame, a blank line between them, before it has room for a panel each; the later sections are cut first", () => {
    const at = (height: number): AgentLayout => agentLayout(height, 80, { sections: [6, 2, 4], note: false });
    expect(at(10)).toMatchObject({ lines: 7, title: true, frames: "none" }); // The hint, the status line, the title, and the first seven lines.
    expect(at(15)).toEqual({ hints: true, status: true, note: false, lines: 12, title: true, gap: false, breaks: false, frames: "none" });
    expect(at(16)).toEqual({ hints: true, status: true, note: false, lines: 12, title: true, gap: true, breaks: false, frames: "none" });
    expect(at(17)).toMatchObject({ gap: true, breaks: false, frames: "none" }); // One line short of the two blanks between the sections.
    expect(at(18)).toEqual({ hints: true, status: true, note: false, lines: 12, title: true, gap: false, breaks: true, frames: "one" });
    expect(at(19)).toMatchObject({ frames: "one" });
    expect(at(20)).toEqual({ hints: true, status: true, note: false, lines: 12, title: true, gap: false, breaks: false, frames: "each" }); // 12 lines and two borders a panel.
    expect(at(40)).toEqual(at(20));
    expect(agentLayout(13, 80, { sections: [6, 2], note: false })).toMatchObject({ frames: "one", breaks: true });
    expect(agentLayout(14, 80, { sections: [6, 2], note: false })).toMatchObject({ frames: "each", breaks: false });
  });

  it("is unframed below the width the border needs, at every height: the title, a blank line, and the lines, with the blanks between the sections when they fit", () => {
    expect(agentLayout(24, MIN_FRAMED_WIDTH - 1, { sections: [6], note: false })).toEqual({ hints: true, status: true, note: false, lines: 6, title: true, gap: true, breaks: false, frames: "none" });
    expect(agentLayout(24, MIN_FRAMED_WIDTH, { sections: [6], note: false })).toMatchObject({ gap: false, frames: "each" });
    expect(agentLayout(24, MIN_FRAMED_WIDTH - 1, { sections: [6, 2, 4], note: false })).toEqual({ hints: true, status: true, note: false, lines: 12, title: true, gap: true, breaks: true, frames: "none" });
    expect(agentLayout(8, 20, { sections: [2], note: true })).toEqual({ hints: true, status: true, note: true, lines: 2, title: true, gap: true, breaks: false, frames: "none" });
  });

  it("never uses more lines than it has, and never hides at a greater height what it shows at a smaller one", () => {
    for (const width of [80, MIN_FRAMED_WIDTH, MIN_FRAMED_WIDTH - 1, 20]) {
      for (const size of [{ sections: [6], note: false }, { sections: [2], note: true }, { sections: [6, 2, 1], note: false }, { sections: [6, 2, 4], note: false }, { sections: [5, 2], note: false }]) {
        let before = agentLayout(0, width, size);
        for (let height = 0; height <= 30; height += 1) {
          const layout = agentLayout(height, width, size);
          const name = `${String(width)} x ${String(height)} ${JSON.stringify(size.sections)}`;
          expect(used(layout, size.sections.length), name).toBeLessThanOrEqual(height);
          expect(layout.lines, name).toBeGreaterThanOrEqual(before.lines);
          for (const part of ["hints", "status", "note", "title"] as const) if (before[part]) expect(layout[part], `${name} ${part}`).toBe(true);
          expect(ORDER[layout.frames], name).toBeGreaterThanOrEqual(ORDER[before.frames]);
          if (before.frames !== "none" || before.gap) expect(layout.frames !== "none" || layout.gap, name).toBe(true);
          if (before.breaks && layout.frames !== "each") expect(layout.breaks, name).toBe(true);
          before = layout;
        }
      }
    }
  });

  it("takes a height that is not a whole number of lines, or less than none, as the lines it can use", () => {
    const size = { sections: [6, 2, 4], note: false };
    expect(agentLayout(Number.NaN, 80, size)).toEqual(agentLayout(0, 80, size));
    expect(agentLayout(-3, 80, size)).toEqual(agentLayout(0, 80, size));
    expect(agentLayout(18.7, 80, size)).toEqual(agentLayout(18, 80, size));
  });
});

describe("overviewLine", () => {
  const INSTALLED: OverviewLine = { field: "installed", label: "Installed", value: "yes, native installer" };
  const mcp: OverviewLine = { field: "mcp", label: "MCP servers", value: "off (turn on Read MCP servers in Settings)" };

  it("pads the label to the widest label and two spaces, so the values line up", () => {
    expect(labelWidth([INSTALLED, mcp])).toBe(11);
    expect(overviewLine(INSTALLED, 11, 76)).toEqual({ label: "Installed    ", value: "yes, native installer" });
  });

  it("draws a line with no label from the left, with no label column, cut to the width", () => {
    const placeholder: OverviewLine = { field: "limits", label: "", value: "reading", dim: true };
    expect(labelWidth([INSTALLED, placeholder])).toBe(9);
    expect(overviewLine(placeholder, 11, 76)).toEqual({ label: "", value: "reading" });
    expect(overviewLine(placeholder, 11, 4)).toEqual({ label: "", value: "rea…" });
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

  const limit: OverviewLine = { field: "limit-1", label: "5-hour", value: "42% used, resets 16:30", limit: { percent: 42, level: "low", reset: "16:30" } };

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
