import { describe, expect, it } from "vitest";
import { AREAS } from "../../lib/areas.js";
import { FRAME_EXTRA_LINES, homeLayout } from "./home-layout.js";
import type { HomeLayout } from "./home-layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";

const VERSION = "0.0.0";
/** The lines a layout takes: the art header (`ART_HEIGHT`) stands in for the two title lines, and the panels' four border lines replace the second blank line. */
const BAR = 1;
const used = (layout: HomeLayout): number =>
  Number(layout.hints) + layout.areaRows + Number(layout.update) + Number(layout.notice) + layout.cliRows + Number(layout.cliHeader) + Number(layout.sync) + (layout.art ? ART_HEIGHT : layout.title) + (layout.gaps ? 2 : 0) + (layout.bar ? BAR : 0)
  + (layout.framed ? FRAME_EXTRA_LINES : 0);

describe("homeLayout", () => {
  it("adds the parts in order as the height grows: hints, areas, CLI rows, column header, sync line, title, tagline, art, the blank lines, and the description bar last", () => {
    const at = (height: number, bar = 0): HomeLayout => homeLayout(height, 80, VERSION, AREAS.length, bar);
    expect(at(0)).toEqual({ hints: false, areaRows: 0, update: false, notice: false, cliRows: 0, cliHeader: false, sync: false, title: 0, art: false, gaps: false, bar: false, framed: false });
    expect(at(1)).toMatchObject({ hints: true, areaRows: 0 });
    expect(at(2)).toMatchObject({ areaRows: 1, cliRows: 0 });
    expect(at(3)).toMatchObject({ areaRows: 2, cliRows: 0 });
    expect(at(4)).toMatchObject({ areaRows: 3, cliRows: 0 });
    expect(at(5)).toMatchObject({ areaRows: 4, cliRows: 0 });
    expect(at(6)).toMatchObject({ areaRows: 5, cliRows: 0 });
    expect(at(7)).toMatchObject({ cliRows: 1, cliHeader: false });
    expect(at(9)).toMatchObject({ cliRows: 3, cliHeader: false });
    expect(at(10)).toMatchObject({ cliHeader: true, sync: false });
    expect(at(11)).toMatchObject({ sync: true, title: 0 });
    expect(at(12)).toMatchObject({ title: 1, art: false });
    expect(at(13)).toMatchObject({ title: 2, art: false });
    expect(at(14)).toMatchObject({ title: 2, art: true, gaps: false });
    expect(at(15)).toMatchObject({ title: 2, art: true, gaps: false });
    expect(at(16)).toMatchObject({ art: true, gaps: true, bar: false });
    expect(at(16, BAR)).toMatchObject({ gaps: true, bar: false });
    expect(at(17, BAR)).toMatchObject({ gaps: true, bar: true }); // The bar is the one line, with no divider and no blank line of its own.
    expect(at(19)).toEqual({ hints: true, areaRows: 5, update: false, notice: false, cliRows: 3, cliHeader: true, sync: true, title: 2, art: true, gaps: true, bar: false, framed: true }); // With no bar to draw, 16 lines hold everything and the panels need three more.
    expect(at(18)).toMatchObject({ gaps: true, framed: false });
    expect(at(17, BAR)).toMatchObject({ gaps: true, bar: true, framed: false });
    expect(at(19, BAR)).toMatchObject({ bar: true, framed: false });
    expect(at(20, BAR)).toMatchObject({ bar: true, framed: true }); // The panels are last: 17 lines hold everything with the bar, and they need three more.
    expect(at(24, BAR)).toEqual({ hints: true, areaRows: 5, update: false, notice: false, cliRows: 3, cliHeader: true, sync: true, title: 2, art: true, gaps: true, bar: true, framed: true });
  });

  it("never hides at a greater height what is shown at a smaller one, never frames below the border's minimum width or before everything else shows, and never takes more lines than there are, at every height from 0 to 40 and width from 20 to 120", () => {
    const flags = (layout: HomeLayout): number[] => [layout.hints, layout.cliHeader, layout.sync, layout.art, layout.gaps, layout.bar, layout.framed].map(Number);
    const sizes = [BAR, 0].flatMap((barRows) => Array.from({ length: 101 }, (_, index) => ({ width: 20 + index, barRows })));
    for (const { width, barRows } of sizes) {
      let before = homeLayout(0, width, VERSION, AREAS.length, barRows);
      for (let height = 1; height <= 40; height += 1) {
        const layout = homeLayout(height, width, VERSION, AREAS.length, barRows);
        const at = `${String(height)}x${String(width)} with bar ${String(barRows)}`;
        expect(used(layout), `lines used at ${at}`).toBeLessThanOrEqual(height);
        if (layout.framed) {
          expect(width, `panels width at ${at}`).toBeGreaterThanOrEqual(MIN_FRAMED_WIDTH);
          expect([layout.areaRows, layout.cliRows, layout.sync, layout.gaps, layout.bar === (barRows > 0)], `everything else at ${at}`).toEqual([AREAS.length, 3, true, true, true]);
        }
        expect(layout.areaRows, `areas at ${at}`).toBeGreaterThanOrEqual(before.areaRows);
        expect(layout.cliRows, `CLI rows at ${at}`).toBeGreaterThanOrEqual(before.cliRows);
        expect(layout.title, `title at ${at}`).toBeGreaterThanOrEqual(before.title);
        flags(layout).forEach((flag, index) => { expect(flag, `part ${String(index)} at ${at}`).toBeGreaterThanOrEqual(flags(before)[index] ?? 0); });
        before = layout;
      }
    }
  });

  describe("the update line", () => {
    const at = (height: number, width = 80, bar = BAR): HomeLayout => homeLayout(height, width, VERSION, AREAS.length, bar, 1);

    it("comes right after the areas as the height grows, so it goes just before an area does, and then the rest follows one line later", () => {
      expect(at(6)).toMatchObject({ hints: true, areaRows: 5, update: false });
      expect(at(7)).toMatchObject({ areaRows: 5, update: true, cliRows: 0 });
      expect(at(8)).toMatchObject({ update: true, cliRows: 1 });
      expect(at(18)).toMatchObject({ update: true, bar: true, framed: false }); // One line later than without it (17).
      expect(at(21)).toMatchObject({ update: true, bar: true, framed: true }); // And the panels one line later too (20).
      expect(at(20)).toMatchObject({ update: true, framed: false });
    });

    it("changes nothing when there is none: the default is no line", () => {
      for (let height = 0; height <= 30; height += 1) {
        expect(homeLayout(height, 80, VERSION, AREAS.length, BAR, 0), String(height)).toEqual(homeLayout(height, 80, VERSION, AREAS.length, BAR));
        expect(homeLayout(height, 80, VERSION, AREAS.length, BAR).update, String(height)).toBe(false);
      }
    });

    it("is never shown without every area, never takes more lines than there are, and never hides at a greater height what a smaller one shows, from 0 to 40 lines and 20 to 120 columns", () => {
      const flags = (layout: HomeLayout): number[] => [layout.hints, layout.update, layout.cliHeader, layout.sync, layout.art, layout.gaps, layout.bar, layout.framed].map(Number);
      for (let width = 20; width <= 120; width += 1) {
        let before = at(0, width);
        for (let height = 1; height <= 40; height += 1) {
          const layout = at(height, width);
          const where = `${String(height)}x${String(width)}`;
          expect(used(layout), `lines used at ${where}`).toBeLessThanOrEqual(height);
          if (layout.update) expect(layout.areaRows, `areas at ${where}`).toBe(AREAS.length);
          if (layout.cliRows > 0 || layout.framed) expect(layout.update, `the line before the rest at ${where}`).toBe(true);
          flags(layout).forEach((flag, index) => { expect(flag, `part ${String(index)} at ${where}`).toBeGreaterThanOrEqual(flags(before)[index] ?? 0); });
          before = layout;
        }
      }
    });
  });

  describe("the new options line", () => {
    const at = (height: number, updateRows = 0, width = 80): HomeLayout => homeLayout(height, width, VERSION, AREAS.length, BAR, updateRows, 1);

    it("comes right after the areas as the height grows, before the update line and the CLI table, so it goes after them as the height shrinks", () => {
      expect(at(6, 1)).toMatchObject({ areaRows: 5, notice: false, update: false });
      expect(at(7, 1)).toMatchObject({ areaRows: 5, notice: true, update: false, cliRows: 0 }); // The update line goes first.
      expect(at(8, 1)).toMatchObject({ notice: true, update: true, cliRows: 0 });
      expect(at(9, 1)).toMatchObject({ notice: true, update: true, cliRows: 1 });
      expect(at(7)).toMatchObject({ notice: true, cliRows: 0 }); // With no update line, the CLI table follows it.
      expect(at(8)).toMatchObject({ notice: true, cliRows: 1 });
      expect(at(19, 1)).toMatchObject({ notice: true, update: true, bar: true, framed: false }); // Two lines later than with neither (17).
      expect(at(22, 1)).toMatchObject({ notice: true, update: true, bar: true, framed: true });
      expect(at(21, 1)).toMatchObject({ framed: false });
    });

    it("changes nothing when there is none: the default is no line", () => {
      for (let height = 0; height <= 30; height += 1) {
        for (const updateRows of [0, 1]) {
          const where = `${String(height)} with update ${String(updateRows)}`;
          expect(homeLayout(height, 80, VERSION, AREAS.length, BAR, updateRows, 0), where).toEqual(homeLayout(height, 80, VERSION, AREAS.length, BAR, updateRows));
          expect(homeLayout(height, 80, VERSION, AREAS.length, BAR, updateRows).notice, where).toBe(false);
        }
      }
    });

    it("is never shown without every area, comes before the update line and the CLI table, never takes more lines than there are, and never hides at a greater height what a smaller one shows, from 0 to 40 lines and 20 to 120 columns", () => {
      const flags = (layout: HomeLayout): number[] => [layout.hints, layout.notice, layout.update, layout.cliHeader, layout.sync, layout.art, layout.gaps, layout.bar, layout.framed].map(Number);
      for (const updateRows of [0, 1]) {
        for (let width = 20; width <= 120; width += 1) {
          let before = at(0, updateRows, width);
          for (let height = 1; height <= 40; height += 1) {
            const layout = at(height, updateRows, width);
            const where = `${String(height)}x${String(width)} with update ${String(updateRows)}`;
            expect(used(layout), `lines used at ${where}`).toBeLessThanOrEqual(height);
            if (layout.notice) expect(layout.areaRows, `areas at ${where}`).toBe(AREAS.length);
            if (layout.update || layout.cliRows > 0 || layout.framed) expect(layout.notice, `the line before the rest at ${where}`).toBe(true);
            flags(layout).forEach((flag, index) => { expect(flag, `part ${String(index)} at ${where}`).toBeGreaterThanOrEqual(flags(before)[index] ?? 0); });
            before = layout;
          }
        }
      }
    });
  });

  it("drops the art before it cuts the title: below the width the art and the whole text need, the art is gone and the title text stays", () => {
    const need = artLineWidth(VERSION);
    expect(homeLayout(24, need, VERSION, AREAS.length, 0)).toMatchObject({ art: true, title: 2 });
    expect(homeLayout(24, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, title: 2 });
    // With no art to wait for, the blank lines come as soon as the title text is whole and two lines are left.
    expect(homeLayout(14, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, gaps: false });
    expect(homeLayout(15, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, gaps: true });
    expect(homeLayout(24, 20, VERSION, AREAS.length, 0)).toMatchObject({ art: false, title: 2 });
  });

  it("frames from the border's minimum width, and draws the unframed page below it, at a height with room for the panels", () => {
    expect(homeLayout(24, MIN_FRAMED_WIDTH, VERSION, AREAS.length, BAR).framed).toBe(true);
    expect(homeLayout(24, MIN_FRAMED_WIDTH - 1, VERSION, AREAS.length, BAR)).toMatchObject({ framed: false, bar: true, gaps: true });
  });

  it("is not thrown by a height or width that is not a whole number", () => {
    expect(homeLayout(Number.NaN, 80, VERSION, AREAS.length, 0).hints).toBe(false);
    expect(homeLayout(7.9, 80, VERSION, AREAS.length, 0)).toEqual(homeLayout(7, 80, VERSION, AREAS.length, 0));
    expect(homeLayout(24, Number.NaN, VERSION, AREAS.length, 0).art).toBe(false);
  });
});
