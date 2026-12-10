import { describe, expect, it } from "vitest";
import { AREAS } from "../../lib/areas.js";
import { AREA_DIVIDER, areaLine, sessionsDetail, titleLines, titleText } from "./home-lines.js";
import { INDENT } from "../../lib/indent.js";
import { ART_GAP, ART_WIDTH, HOME_TAGLINE, artLineWidth } from "../../components/terminal-art.js";
import { cellWidth } from "../../../text.js";

const [sessions, mcp] = AREAS;
if (!sessions || !mcp) throw new Error("the areas changed");

describe("the title text", () => {
  it("is Jarbas and the version, then one fixed tagline", () => {
    expect(titleText("1.2.3")).toBe("Jarbas 1.2.3");
    expect(titleLines("1.2.3")).toEqual(["Jarbas 1.2.3", HOME_TAGLINE]);
  });

  it("is plain text with no path", () => {
    expect(HOME_TAGLINE).not.toMatch(/[/\\~]/);
  });
});

describe("artLineWidth", () => {
  it("is the indent and the wider of the tagline and the wordmark with the gap and the version", () => {
    expect(HOME_TAGLINE).toBe("Find your sessions and keep an eye on your coding agents.");
    expect(artLineWidth("0.0.0")).toBe(cellWidth(INDENT) + cellWidth(HOME_TAGLINE));
    expect(artLineWidth("0.0.0")).toBeLessThanOrEqual(80);
  });

  it("follows a version so long that the wordmark line is the wider one", () => {
    expect(artLineWidth("1".repeat(60))).toBe(cellWidth(INDENT) + ART_WIDTH + cellWidth(ART_GAP) + 60);
  });
});

describe("sessionsDetail", () => {
  it("is the count in parentheses, the same for one as for many", () => {
    expect(sessionsDetail(0)).toBe("(0)");
    expect(sessionsDetail(1)).toBe("(1)");
    expect(sessionsDetail(142)).toBe("(142)");
  });

  it("adds how many run right now, only when at least one does", () => {
    expect(sessionsDetail(15, 3)).toBe("(15, 3 running)");
    expect(sessionsDetail(15, 1)).toBe("(15, 1 running)");
    expect(sessionsDetail(15, 0)).toBe("(15)");
  });
});

describe("areaLine", () => {
  it("is the number, a divider dot, and the label, with no mark: the screen draws the mark before it", () => {
    expect(areaLine(sessions, "", 40).lead).toBe("1 · Sessions");
    expect(areaLine(mcp, "", 40).lead).toBe("2 · MCP servers");
    expect(AREA_DIVIDER).toBe("·");
  });

  it("splits the lead at the divider, so the screen can colour it alone, and the runs joined are the lead", () => {
    const line = areaLine(mcp, "", 40);
    expect([line.head, line.divider, line.tail]).toEqual(["2 ", "·", " MCP servers"]);
    for (const width of [0, 1, 2, 3, 4, 5, 6, 8, 15, 40]) {
      const cut = areaLine(mcp, "(12)", width);
      expect(cut.head + cut.divider + cut.tail, `width ${String(width)}`).toBe(cut.lead);
    }
    expect(areaLine(mcp, "", 4)).toMatchObject({ lead: "2 ·…", head: "2 ", divider: "·", tail: "…" });
    expect(areaLine(mcp, "", 3)).toMatchObject({ lead: "2 …", head: "2 ", divider: "…", tail: "" }); // Cut at the divider: the ellipsis takes its place, uncoloured by the screen only if it is not the divider.
    expect(areaLine(mcp, "", 2)).toMatchObject({ lead: "2…", head: "2…", divider: "", tail: "" });
  });

  it("puts the detail right after the label, one space away, with no padding to the right edge", () => {
    const line = areaLine(sessions, "(12)", 40);
    expect(line.detail).toBe("(12)");
    expect(line.gap).toBe(" ");
    expect(cellWidth(line.lead + line.gap + line.detail)).toBe(12 + 1 + 4);
  });

  it("drops the detail, and not the label, when they do not fit together with a gap of one", () => {
    expect(areaLine(sessions, "(12)", 12 + 1 + 4)).toMatchObject({ gap: " ", detail: "(12)" });
    expect(areaLine(sessions, "(12)", 12 + 1 + 3)).toEqual({ lead: "1 · Sessions", head: "1 ", divider: "·", tail: " Sessions", gap: "", detail: "" });
  });

  it("cuts the label with an ellipsis when even that does not fit, and never wraps", () => {
    const line = areaLine(mcp, "", 8);
    expect(cellWidth(line.lead)).toBeLessThanOrEqual(8);
    expect(line.lead.endsWith("…")).toBe(true);
    expect(areaLine(mcp, "", 0).lead).toBe("");
  });
});
