import { describe, expect, it } from "vitest";
import { AREAS } from "../../lib/areas.js";
import { areaLine, sessionsDetail, titleLines, titleText } from "./home-lines.js";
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
  it("counts sessions, with the singular for one", () => {
    expect(sessionsDetail(0)).toBe("0 sessions");
    expect(sessionsDetail(1)).toBe("1 session");
    expect(sessionsDetail(142)).toBe("142 sessions");
  });
});

describe("areaLine", () => {
  it("marks the selected area with `> ` and leaves the others with two spaces", () => {
    expect(areaLine(sessions, true, "", 40).lead).toBe("> 1 Sessions");
    expect(areaLine(mcp, false, "", 40).lead).toBe("  2 MCP servers");
  });

  it("puts the detail at the right edge, the line exactly as wide as the room", () => {
    const line = areaLine(sessions, true, "12 sessions", 40);
    expect(line.detail).toBe("12 sessions");
    expect(cellWidth(line.lead + line.gap + line.detail)).toBe(40);
  });

  it("drops the detail, and not the label, when they do not fit together with a gap of two", () => {
    expect(areaLine(sessions, false, "12 sessions", 12 + 11 + 2)).toMatchObject({ detail: "12 sessions" });
    expect(areaLine(sessions, false, "12 sessions", 12 + 11 + 1)).toEqual({ lead: "  1 Sessions", gap: "", detail: "" });
  });

  it("cuts the label with an ellipsis when even that does not fit, and never wraps", () => {
    const line = areaLine(mcp, true, "", 8);
    expect(cellWidth(line.lead)).toBeLessThanOrEqual(8);
    expect(line.lead.endsWith("…")).toBe(true);
    expect(areaLine(mcp, true, "", 0).lead).toBe("");
  });
});
