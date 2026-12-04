import { describe, expect, it } from "vitest";
import { HEADING_LINES, WELCOME_TEXT_LINES, setupLayout } from "./setup-layout.js";
import type { SetupLayout } from "./setup-layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";

const ITEMS = 6;
const BAR = 1;
const VERSION = "0.0.0";
const FIRST = { width: 80, version: VERSION };
const used = (layout: SetupLayout): number =>
  Number(layout.hints) + layout.itemRows + (layout.headings ? HEADING_LINES : 0) + (layout.art ? ART_HEIGHT + 1 : Number(layout.title)) + (layout.bar ? BAR : 0)
  + Number(layout.gap) + layout.welcome;

describe("setupLayout", () => {
  it("adds the parts in order as the height grows: hints, the option lines, the headings, the title, the description bar, the blank line, the welcome block a line at a time, and the art last", () => {
    const at = (height: number): SetupLayout => setupLayout(height, ITEMS, BAR, FIRST);
    expect(at(0)).toEqual({ hints: false, itemRows: 0, headings: false, title: false, bar: false, gap: false, welcome: 0, art: false });
    expect(at(1)).toMatchObject({ hints: true, itemRows: 0 });
    expect(at(2)).toMatchObject({ itemRows: 1 });
    expect(at(7)).toMatchObject({ itemRows: 6, headings: false });
    expect(at(9)).toMatchObject({ headings: false });
    expect(at(10)).toMatchObject({ headings: true, title: false });
    expect(at(11)).toMatchObject({ title: true, bar: false });
    expect(at(12)).toMatchObject({ bar: true, gap: false });
    expect(at(13)).toMatchObject({ gap: true, welcome: 0 });
    expect(at(14)).toMatchObject({ welcome: 1, art: false });
    expect(at(15)).toMatchObject({ welcome: 2 });
    expect(at(16)).toMatchObject({ welcome: 3 });
    expect(at(17)).toMatchObject({ welcome: 4, art: false });
    expect(at(19)).toMatchObject({ welcome: 4, art: false });
    expect(at(20)).toMatchObject({ welcome: 4, art: true });
    expect(at(24)).toEqual({ hints: true, itemRows: 6, headings: true, title: true, bar: true, gap: true, welcome: 4, art: true }); // 80 by 24 shows everything.
  });

  it("has neither the welcome line nor the art for Settings, and no more than the title and the blank line", () => {
    expect(setupLayout(15, ITEMS, BAR)).toEqual({ hints: true, itemRows: 6, headings: true, title: true, bar: true, gap: true, welcome: 0, art: false });
    expect(setupLayout(40, ITEMS, BAR)).toMatchObject({ welcome: 0, art: false });
  });

  it("drops the art when the width is short of what the art and its text need, and keeps the welcome line", () => {
    const need = artLineWidth(VERSION);
    expect(setupLayout(24, ITEMS, BAR, { width: need, version: VERSION }).art).toBe(true);
    expect(setupLayout(24, ITEMS, BAR, { width: need - 1, version: VERSION })).toMatchObject({ art: false, welcome: WELCOME_TEXT_LINES });
  });

  it("drops the art first, then the welcome block from its last line upward (its title line last), then the blank line, and the description bar before an option line: no height has the bar with fewer than all the option lines", () => {
    for (let height = 0; height <= 40; height += 1) {
      const layout = setupLayout(height, ITEMS, BAR, FIRST);
      if (layout.art) expect(layout.welcome, `art at ${String(height)}`).toBe(WELCOME_TEXT_LINES);
      if (layout.welcome > 0) expect(layout.bar && layout.gap, `welcome at ${String(height)}`).toBe(true);
      if (layout.gap) expect(layout.bar, `gap at ${String(height)}`).toBe(true);
      if (layout.bar) expect(layout.itemRows, `bar at ${String(height)}`).toBe(ITEMS);
    }
  });

  it("lets the header follow the title when there is no bar to draw (the popup has its place): the blank line, the welcome block, and the art are added in the same order", () => {
    const at = (height: number): SetupLayout => setupLayout(height, ITEMS, 0, FIRST);
    expect(at(11)).toMatchObject({ title: true, gap: false });
    expect(at(12)).toMatchObject({ gap: true, welcome: 0 });
    expect(at(13)).toMatchObject({ welcome: 1, art: false });
    expect(at(16)).toMatchObject({ welcome: 4, art: false });
    expect(at(18)).toMatchObject({ welcome: 4, art: false });
    expect(at(19)).toMatchObject({ welcome: 4, art: true });
    expect(at(30).bar).toBe(false);
  });

  it("shows the welcome block one line a height from the top, so that at 17 down to 13 rows it has 4, 3, 2, 1, and 0 lines (the title line is the last to go)", () => {
    expect([17, 16, 15, 14, 13].map((height) => setupLayout(height, ITEMS, BAR, FIRST).welcome)).toEqual([4, 3, 2, 1, 0]);
  });

  it("never takes more lines than there are, and never hides at a greater height what is shown at a smaller one", () => {
    for (const bar of [BAR, 0]) {
      for (let width = 20; width <= 120; width += 1) {
        let before = setupLayout(0, ITEMS, bar, { width, version: VERSION });
        for (let height = 1; height <= 40; height += 1) {
          const layout = setupLayout(height, ITEMS, bar, { width, version: VERSION });
          const at = `${String(height)}x${String(width)} with bar ${String(bar)}`;
          expect(used(layout), `at ${at}`).toBeLessThanOrEqual(height);
          expect(layout.itemRows).toBeGreaterThanOrEqual(before.itemRows);
          for (const part of ["hints", "headings", "title", "bar", "gap", "welcome", "art"] as const) {
            if (part === "title" && layout.art) continue; // The art stands in for the plain title line.
            expect(Number(layout[part]), `${part} at ${at}`).toBeGreaterThanOrEqual(Number(before[part]));
          }
          before = layout;
        }
      }
    }
  });

  it("has no bar for an item with no text, and survives a height that is not a whole number", () => {
    expect(setupLayout(30, ITEMS, 0).bar).toBe(false);
    expect(setupLayout(Number.NaN, ITEMS, BAR).hints).toBe(false);
    expect(setupLayout(9.9, ITEMS, BAR)).toEqual(setupLayout(9, ITEMS, BAR));
  });
});
