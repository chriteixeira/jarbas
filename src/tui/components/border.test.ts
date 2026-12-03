import { describe, expect, it } from "vitest";
import { borderTop } from "./border.js";
import type { BorderTop } from "./border.js";
import { cellWidth } from "../../text.js";

/** The pieces joined into one line. */
const joinBorder = (pieces: BorderTop): string => `${pieces.lead}${pieces.title}${pieces.fill}${pieces.right}${pieces.tail}`;

const line = (width: number, title: string, right?: string, detail?: string): string => joinBorder(borderTop(width, title, right, detail));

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

  describe("with a detail after the title", () => {
    const folder = "~/project/chriteixeira/jarbas";
    const right = "search: log  archived shown  3/102";

    it("puts the detail after the title, before the dashes", () => {
      expect(line(58, "Sessions", "3/102", "~/project/jarbas")).toBe("╭─ Sessions · ~/project/jarbas ────────────────── 3/102 ─╮");
      expect(line(60, "Sessions", "3/102", folder)).toBe("╭─ Sessions · ~/project/chriteixeira/jarbas ─────── 3/102 ─╮");
      expect(line(30, "Sessions", "3/102", "all")).toBe("╭─ Sessions · all ─── 3/102 ─╮");
    });

    it("keeps the title and the detail in the title piece", () => {
      expect(borderTop(30, "Sessions", "3/102", "all").title).toBe("Sessions · all");
    });

    it("cuts the detail from its start before it touches the right-hand text", () => {
      expect(line(80, "Sessions", right, folder)).toBe(`╭─ Sessions · …oject/chriteixeira/jarbas ─ ${right} ─╮`);
      expect(line(68, "Sessions", right, folder)).toBe(`╭─ Sessions · …ixeira/jarbas ─ ${right} ─╮`);
      expect(line(60, "Sessions", right, folder)).toBe(`╭─ Sessions · …arbas ─ ${right} ─╮`);
    });

    it("drops the detail when it would keep fewer than 4 cells, and then cuts the right-hand text as before", () => {
      expect(line(56, "Sessions", right, folder)).toBe(line(56, "Sessions", right));
      expect(line(40, "Sessions", right, folder)).toBe(line(40, "Sessions", right));
      expect(line(28, "Sessions", "3/102", folder)).toBe("╭─ Sessions ─────── 3/102 ─╮");
      expect(line(22, "Sessions", "3/102", folder)).toBe(line(22, "Sessions", "3/102"));
    });

    it("keeps the cut mark and at least 3 characters of the end of the detail", () => {
      expect(line(29, "Sessions", "3/102", folder)).toBe("╭─ Sessions · …bas ─ 3/102 ─╮");
      expect(line(30, "Sessions", "3/102", folder)).toBe("╭─ Sessions · …rbas ─ 3/102 ─╮");
    });

    it("leaves the line alone when the detail is empty", () => {
      expect(line(30, "Sessions", "3/102", "")).toBe(line(30, "Sessions", "3/102"));
    });

    it("never overlaps and is exactly as wide as asked, at every width", () => {
      const long = "search: a very long query here  archived shown  120/1200";
      for (const detail of [folder, "all", "~", "日本語の/フォルダ/名前", "x".repeat(200)]) {
        for (let width = 0; width <= 160; width += 1) {
          const pieces = borderTop(width, "Sessions", long, detail);
          expect(cellWidth(joinBorder(pieces))).toBe(width);
          // The counter stays whenever there is room for more than a scrap of the right-hand text.
          if (cellWidth(pieces.right) >= 9) expect(pieces.right.endsWith("120/1200")).toBe(true);
          // A detail that is drawn follows the whole title.
          if (pieces.title.includes(" · ")) expect(pieces.title.startsWith("Sessions · ")).toBe(true);
        }
      }
    });

    it("never cuts the right-hand text while the detail can still be cut", () => {
      for (let width = 60; width <= 120; width += 1) {
        expect(borderTop(width, "Sessions", right, folder).right).toBe(right);
      }
    });

    it("ignores the detail when there is no title", () => {
      expect(line(20, "", "3/102", "all")).toBe(line(20, "", "3/102"));
    });
  });
});
