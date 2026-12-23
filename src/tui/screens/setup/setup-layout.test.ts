import { describe, expect, it } from "vitest";
import { FRAME_EXTRA_LINES, WELCOME_TEXT_LINES, headingLines, setupLayout } from "./setup-layout.js";
import type { SetupLayout } from "./setup-layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";

/** Seven rows in two lists. */
const LISTS = [3, 4];
const ITEMS = 7;
/** Settings: the three CLIs, the seven options, and the Backup part's one row. */
const SETTINGS = [3, 7, 1];
const BAR = 1;
const VERSION = "0.0.0";
const FIRST = { version: VERSION };
const used = (layout: SetupLayout, lists: readonly number[] = LISTS): number =>
  Number(layout.hints) + layout.itemRows + (layout.framed ? headingLines(lists.length) + FRAME_EXTRA_LINES : layout.headings ? headingLines(lists.length) : 0) + (layout.art ? ART_HEIGHT + 1 : Number(layout.title)) + (layout.bar ? BAR : 0)
  + Number(layout.gap) + layout.welcome;

describe("setupLayout", () => {
  it("adds the parts in order as the height grows: hints, the option lines, the headings, the title, the description bar, the blank line, the welcome block a line at a time, the two panels, and the art last", () => {
    const at = (height: number): SetupLayout => setupLayout(height, 80, LISTS, BAR, FIRST);
    expect(at(0)).toEqual({ hints: false, itemRows: 0, headings: false, title: false, bar: false, gap: false, welcome: 0, art: false, framed: false });
    expect(at(1)).toMatchObject({ hints: true, itemRows: 0 });
    expect(at(2)).toMatchObject({ itemRows: 1 });
    expect(at(8)).toMatchObject({ itemRows: 7, headings: false });
    expect(at(10)).toMatchObject({ headings: false });
    expect(at(11)).toMatchObject({ headings: true, title: false });
    expect(at(12)).toMatchObject({ title: true, bar: false });
    expect(at(13)).toMatchObject({ bar: true, gap: false });
    expect(at(14)).toMatchObject({ gap: true, welcome: 0 });
    expect(at(15)).toMatchObject({ welcome: 1, art: false });
    expect(at(16)).toMatchObject({ welcome: 2 });
    expect(at(17)).toMatchObject({ welcome: 3 });
    expect(at(18)).toMatchObject({ welcome: 4, art: false, framed: false });
    expect(at(18 + FRAME_EXTRA_LINES)).toMatchObject({ welcome: 4, art: false, framed: true });
    expect(at(18 + FRAME_EXTRA_LINES + ART_HEIGHT - 1)).toMatchObject({ welcome: 4, art: false, framed: true });
    expect(at(18 + FRAME_EXTRA_LINES + ART_HEIGHT)).toMatchObject({ welcome: 4, art: true, framed: true });
    expect(at(24)).toEqual({ hints: true, itemRows: 7, headings: true, title: true, bar: true, gap: true, welcome: 4, art: true, framed: true }); // With seven option lines, 80 by 24 shows everything, framed.
    // With the screen's ten options (three CLIs, seven options), 80 by 24 is one line short of everything: the art goes and the panels stay.
    expect(setupLayout(24, 80, [3, 7], BAR, FIRST)).toEqual({ hints: true, itemRows: 10, headings: true, title: true, bar: true, gap: true, welcome: 4, art: false, framed: true });
    expect(setupLayout(25, 80, [3, 7], BAR, FIRST)).toMatchObject({ art: true, framed: true });
  });

  it("frames Settings (no welcome block, no art) as soon as the lists, the title, the bar, and the blank line are there and one more line is", () => {
    expect(setupLayout(14, 80, LISTS, BAR)).toEqual({ hints: true, itemRows: 7, headings: true, title: true, bar: true, gap: true, welcome: 0, art: false, framed: false });
    expect(setupLayout(15, 80, LISTS, BAR)).toEqual({ hints: true, itemRows: 7, headings: true, title: true, bar: true, gap: true, welcome: 0, art: false, framed: true });
    expect(setupLayout(40, 80, LISTS, BAR)).toMatchObject({ welcome: 0, art: false, framed: true });
  });

  it("lays out Settings with its third list, the Backup part: two more heading lines (a blank line and its heading), and its panel for one more line than they", () => {
    expect(headingLines(2)).toBe(3);
    expect(headingLines(3)).toBe(5);
    const at = (height: number): SetupLayout => setupLayout(height, 80, SETTINGS, BAR);
    expect(at(16)).toMatchObject({ itemRows: 11, headings: false }); // Every row, in the window, with no heading.
    expect(at(17)).toMatchObject({ itemRows: 11, headings: true, title: false });
    expect(at(19)).toMatchObject({ title: true, bar: true, gap: false });
    expect(at(20)).toEqual({ hints: true, itemRows: 11, headings: true, title: true, bar: true, gap: true, welcome: 0, art: false, framed: false });
    expect(at(21)).toEqual({ hints: true, itemRows: 11, headings: true, title: true, bar: true, gap: true, welcome: 0, art: false, framed: true });
    expect(at(24)).toMatchObject({ framed: true }); // 80 by 24 shows everything, with three lines to spare.
    expect(setupLayout(10, 80, SETTINGS, BAR)).toMatchObject({ itemRows: 9, headings: false, bar: false }); // Too short for every row: the window.
  });

  it("frames the first start without the art as soon as the welcome block is whole and one more line is, when the width is short of what the art needs", () => {
    const narrow = artLineWidth(VERSION) - 1;
    expect(narrow).toBeGreaterThanOrEqual(MIN_FRAMED_WIDTH);
    expect(setupLayout(18, narrow, LISTS, BAR, FIRST)).toMatchObject({ welcome: 4, art: false, framed: false });
    expect(setupLayout(19, narrow, LISTS, BAR, FIRST)).toMatchObject({ welcome: 4, art: false, framed: true });
  });

  it("never frames below the border's minimum width, at every height, and keeps the unframed lists there", () => {
    for (let height = 0; height <= 40; height += 1) {
      expect(setupLayout(height, MIN_FRAMED_WIDTH - 1, LISTS, BAR).framed, `at ${String(height)}`).toBe(false);
      expect(setupLayout(height, MIN_FRAMED_WIDTH, LISTS, BAR).framed, `at ${String(height)}`).toBe(height >= 15);
    }
  });

  it("drops the art when the width is short of what the art and its text need, and keeps the welcome line", () => {
    const need = artLineWidth(VERSION);
    expect(setupLayout(24, need, LISTS, BAR, FIRST).art).toBe(true);
    expect(setupLayout(24, need - 1, LISTS, BAR, FIRST)).toMatchObject({ art: false, welcome: WELCOME_TEXT_LINES, framed: true });
  });

  it("drops the art first, then the panels, then the welcome block from its last line upward (its title line last), then the blank line, and the description bar before an option line: no height has the bar with fewer than all the option lines", () => {
    for (let height = 0; height <= 40; height += 1) {
      const layout = setupLayout(height, 80, LISTS, BAR, FIRST);
      if (layout.art) expect(layout.framed, `art at ${String(height)}`).toBe(true);
      if (layout.framed) expect(layout.welcome, `panels at ${String(height)}`).toBe(WELCOME_TEXT_LINES);
      if (layout.welcome > 0) expect(layout.bar && layout.gap, `welcome at ${String(height)}`).toBe(true);
      if (layout.gap) expect(layout.bar, `gap at ${String(height)}`).toBe(true);
      if (layout.bar) expect(layout.itemRows, `bar at ${String(height)}`).toBe(ITEMS);
    }
  });

  it("lets the header follow the title when there is no bar to draw (the popup has its place): the blank line, the welcome block, the panels, and the art are added in the same order", () => {
    const at = (height: number): SetupLayout => setupLayout(height, 80, LISTS, 0, FIRST);
    expect(at(12)).toMatchObject({ title: true, gap: false });
    expect(at(13)).toMatchObject({ gap: true, welcome: 0 });
    expect(at(14)).toMatchObject({ welcome: 1, art: false });
    expect(at(17)).toMatchObject({ welcome: 4, art: false, framed: false });
    expect(at(17 + FRAME_EXTRA_LINES)).toMatchObject({ welcome: 4, art: false, framed: true });
    expect(at(17 + FRAME_EXTRA_LINES + ART_HEIGHT - 1)).toMatchObject({ art: false, framed: true });
    expect(at(17 + FRAME_EXTRA_LINES + ART_HEIGHT)).toMatchObject({ welcome: 4, art: true, framed: true });
    expect(at(30).bar).toBe(false);
  });

  it("shows the welcome block one line a height from the top, so that at 18 down to 14 rows it has 4, 3, 2, 1, and 0 lines (the title line is the last to go)", () => {
    expect([18, 17, 16, 15, 14].map((height) => setupLayout(height, 80, LISTS, BAR, FIRST).welcome)).toEqual([4, 3, 2, 1, 0]);
  });

  it("never takes more lines than there are, and never hides at a greater height what is shown at a smaller one, at every height from 0 to 40 and width from 20 to 120", () => {
    for (const bar of [BAR, 0]) {
      for (const [header, lists] of [[FIRST, LISTS], [undefined, LISTS], [undefined, SETTINGS]] as const) {
        for (let width = 20; width <= 120; width += 1) {
          let before = setupLayout(0, width, lists, bar, header);
          for (let height = 1; height <= 40; height += 1) {
            const layout = setupLayout(height, width, lists, bar, header);
            const at = `${String(height)}x${String(width)} with bar ${String(bar)}, ${String(lists.length)} lists${header === undefined ? "" : " on the first start"}`;
            expect(used(layout, lists), `at ${at}`).toBeLessThanOrEqual(height);
            expect(layout.itemRows).toBeGreaterThanOrEqual(before.itemRows);
            if (layout.framed) expect(width, `panels width at ${at}`).toBeGreaterThanOrEqual(MIN_FRAMED_WIDTH);
            for (const part of ["hints", "headings", "title", "bar", "gap", "welcome", "art", "framed"] as const) {
              if (part === "title" && layout.art) continue; // The art stands in for the plain title line.
              expect(Number(layout[part]), `${part} at ${at}`).toBeGreaterThanOrEqual(Number(before[part]));
            }
            before = layout;
          }
        }
      }
    }
  });

  it("has no bar for an item with no text, and survives a height or width that is not a whole number", () => {
    expect(setupLayout(30, 80, LISTS, 0).bar).toBe(false);
    expect(setupLayout(Number.NaN, 80, LISTS, BAR).hints).toBe(false);
    expect(setupLayout(9.9, 80, LISTS, BAR)).toEqual(setupLayout(9, 80, LISTS, BAR));
    expect(setupLayout(24, Number.NaN, LISTS, BAR, FIRST).framed).toBe(false);
    expect(setupLayout(24, 40.9, LISTS, BAR)).toEqual(setupLayout(24, 40, LISTS, BAR));
  });
});
