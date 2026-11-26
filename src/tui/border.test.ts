import { describe, expect, it } from "vitest";
import { borderTop, joinBorder } from "./border.js";
import { cellWidth } from "./text.js";

const line = (width: number, title: string, right?: string): string => joinBorder(borderTop(width, title, right));

describe("borderTop", () => {
  it("puts the title on the left and the right-hand text on the right", () => {
    expect(line(30, "Sessions", "3/102")).toBe("╭─ Sessions ───────── 3/102 ─╮");
    expect(line(20, "Details")).toBe("╭─ Details ────────╮");
  });

  it("splits the line into dim pieces and normal texts", () => {
    expect(borderTop(30, "Sessions", "3/102")).toEqual({ lead: "╭─ ", title: "Sessions", fill: " ───────── ", right: "3/102", tail: " ─╮" });
  });

  it.each([0, 1, 2, 3, 5, 6, 7, 10, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 30, 52, 80, 100, 200])("is exactly %i cells wide", (width) => {
    for (const [title, right] of [["Sessions", "3/102"], ["Details", ""], ["Sessions", "search: a very long query here  archived shown  120/1200"], ["", ""], ["Sessions", "日本語の検索  3/4"]] as const) {
      expect(cellWidth(line(width, title, right))).toBe(width);
    }
  });

  it("keeps the counter and cuts the right-hand text from its start when it is long", () => {
    const long = "search: a very long query here  archived shown  12/55";
    expect(line(40, "Sessions", long)).toBe("╭─ Sessions ─ … archived shown  12/55 ─╮");
  });

  it("drops the title for the counter when they do not both fit", () => {
    expect(line(20, "Sessions", "3/102")).toBe("╭────────── 3/102 ─╮");
    expect(line(22, "Sessions", "3/102")).toBe("╭─ Sessions ─ 3/102 ─╮");
  });

  it("cuts the title when it alone is too wide", () => {
    expect(line(10, "Details")).toBe("╭─ Det… ─╮");
  });

  it("leaves only dashes and corners when nothing fits", () => {
    expect(line(6, "Details")).toBe("╭────╮");
    expect(line(2, "Sessions", "1/2")).toBe("╭╮");
    expect(line(1, "Sessions", "1/2")).toBe("─");
    expect(line(0, "Sessions", "1/2")).toBe("");
  });
});
