import { describe, expect, it } from "vitest";
import { BAR_ROWS, MIN_POPUP_TEXT_ROWS, POPUP_FRAME_ROWS, barRows, detailsGeometry, detailsMaxScroll, detailsWindow } from "./description.js";
import type { ItemTexts } from "./description.js";

const TEXTS: ItemTexts = { short: "one", details: ["a", "b", "c", "d", "e"] };

describe("barRows", () => {
  it("is the two dividers and the one line, and nothing for an item with no text, so a screen with nothing to describe loses no row", () => {
    expect(BAR_ROWS).toBe(3);
    expect(barRows(TEXTS)).toBe(3);
    expect(barRows(undefined)).toBe(0);
  });
});

describe("detailsWindow", () => {
  it("shows the lines that fit from the scroll position, with `+N more` in the last row while there is more below", () => {
    expect(detailsWindow(TEXTS.details, 0, 3)).toEqual({ lines: ["a", "b", "+3 more"], scroll: 0, more: true });
    expect(detailsWindow(TEXTS.details, 1, 3)).toEqual({ lines: ["b", "c", "+2 more"], scroll: 1, more: true });
  });

  it("brings a scroll past the end back, so the last page is always full, and shows everything when it fits", () => {
    expect(detailsWindow(TEXTS.details, 99, 3)).toEqual({ lines: ["c", "d", "e"], scroll: 2, more: false });
    expect(detailsWindow(TEXTS.details, 0, 9)).toEqual({ lines: TEXTS.details, scroll: 0, more: false });
    expect(detailsWindow(TEXTS.details, -4, 3).scroll).toBe(0);
  });

  it("shows nothing, safely, when no row is left or the row count is not a whole number", () => {
    expect(detailsWindow(TEXTS.details, 0, 0)).toMatchObject({ lines: [], more: false });
    expect(detailsWindow(TEXTS.details, 0, Number.NaN).lines).toEqual([]);
    expect(detailsWindow(TEXTS.details, 0, 2.9).lines).toEqual(["a", "+4 more"]);
  });
});

describe("detailsGeometry", () => {
  const OPTIONS = 5;
  const least = MIN_POPUP_TEXT_ROWS + POPUP_FRAME_ROWS;

  it("makes the popup as tall as the text needs, its frame included, while the hint line and every option line stay", () => {
    expect(detailsGeometry(24, 5, OPTIONS)).toEqual({ mode: "popup", rows: 5 + POPUP_FRAME_ROWS, textRows: 5 });
    expect(detailsGeometry(24, 50, OPTIONS)).toEqual({ mode: "popup", rows: 24 - 1 - OPTIONS, textRows: 24 - 1 - OPTIONS - POPUP_FRAME_ROWS });
  });

  it("takes the options' room, down to the hint line and the one focused option, when keeping them all leaves too few text lines", () => {
    expect(detailsGeometry(1 + OPTIONS + least, 50, OPTIONS)).toMatchObject({ mode: "popup", rows: least }); // The last height with every option.
    expect(detailsGeometry(OPTIONS + least, 50, OPTIONS)).toMatchObject({ mode: "popup", rows: OPTIONS + least - 2 }); // One less: the focused option and the hint only.
    expect(detailsGeometry(2 + least, 50, OPTIONS)).toMatchObject({ mode: "popup", rows: least });
  });

  it("covers the whole screen, with the title and the hint line, when even that leaves too few text lines", () => {
    expect(detailsGeometry(1 + least, 50, OPTIONS)).toEqual({ mode: "full", rows: 1 + least, textRows: 1 + least - 3 });
    expect(detailsGeometry(0, 50, OPTIONS)).toEqual({ mode: "full", rows: 0, textRows: 0 });
    expect(detailsGeometry(Number.NaN, 50, OPTIONS).mode).toBe("full");
  });

  it("scrolls as far as the last page of text rows, and not at all when the text fits", () => {
    expect(detailsMaxScroll(20, detailsGeometry(24, 20, OPTIONS))).toBe(4); // 16 text rows of 20 lines.
    expect(detailsMaxScroll(5, detailsGeometry(24, 5, OPTIONS))).toBe(0);
  });
});
