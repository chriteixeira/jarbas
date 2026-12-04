import { describe, expect, it } from "vitest";
import { AREAS } from "../../lib/areas.js";
import { homeLayout } from "./home-layout.js";
import type { HomeLayout } from "./home-layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";

const VERSION = "0.0.0";
/** The lines a layout takes: the art header (`ART_HEIGHT`) stands in for the two title lines. */
const BAR = 1;
const used = (layout: HomeLayout): number =>
  Number(layout.hints) + layout.areaRows + layout.cliRows + Number(layout.cliHeader) + Number(layout.sync) + (layout.art ? ART_HEIGHT : layout.title) + (layout.gaps ? 2 : 0) + (layout.bar ? BAR : 0);

describe("homeLayout", () => {
  it("adds the parts in order as the height grows: hints, areas, CLI rows, column header, sync line, title, tagline, art, the blank lines, and the description bar last", () => {
    const at = (height: number, bar = 0): HomeLayout => homeLayout(height, 80, VERSION, AREAS.length, bar);
    expect(at(0)).toEqual({ hints: false, areaRows: 0, cliRows: 0, cliHeader: false, sync: false, title: 0, art: false, gaps: false, bar: false });
    expect(at(1)).toMatchObject({ hints: true, areaRows: 0 });
    expect(at(2)).toMatchObject({ areaRows: 1, cliRows: 0 });
    expect(at(3)).toMatchObject({ areaRows: 2, cliRows: 0 });
    expect(at(4)).toMatchObject({ areaRows: 3, cliRows: 0 });
    expect(at(5)).toMatchObject({ areaRows: 4, cliRows: 0 });
    expect(at(6)).toMatchObject({ cliRows: 1, cliHeader: false });
    expect(at(8)).toMatchObject({ cliRows: 3, cliHeader: false });
    expect(at(9)).toMatchObject({ cliHeader: true, sync: false });
    expect(at(10)).toMatchObject({ sync: true, title: 0 });
    expect(at(11)).toMatchObject({ title: 1, art: false });
    expect(at(12)).toMatchObject({ title: 2, art: false });
    expect(at(13)).toMatchObject({ title: 2, art: true, gaps: false });
    expect(at(14)).toMatchObject({ title: 2, art: true, gaps: false });
    expect(at(15)).toMatchObject({ art: true, gaps: true, bar: false });
    expect(at(15, BAR)).toMatchObject({ gaps: true, bar: false });
    expect(at(16, BAR)).toMatchObject({ gaps: true, bar: true }); // The bar is the one line, with no divider and no blank line of its own.
    expect(at(24)).toEqual({ hints: true, areaRows: 4, cliRows: 3, cliHeader: true, sync: true, title: 2, art: true, gaps: true, bar: false });
    expect(at(24, BAR)).toMatchObject({ gaps: true, bar: true });
  });

  it("never hides at a greater height what is shown at a smaller one, and never takes more lines than there are, at every height", () => {
    const flags = (layout: HomeLayout): number[] => [layout.hints, layout.cliHeader, layout.sync, layout.art, layout.gaps, layout.bar].map(Number);
    for (let width = 20; width <= 120; width += 1) {
      let before = homeLayout(0, width, VERSION, AREAS.length, BAR);
      for (let height = 1; height <= 40; height += 1) {
        const layout = homeLayout(height, width, VERSION, AREAS.length, BAR);
        const at = `${String(height)}x${String(width)}`;
        expect(used(layout), `lines used at ${at}`).toBeLessThanOrEqual(height);
        expect(layout.areaRows, `areas at ${at}`).toBeGreaterThanOrEqual(before.areaRows);
        expect(layout.cliRows, `CLI rows at ${at}`).toBeGreaterThanOrEqual(before.cliRows);
        expect(layout.title, `title at ${at}`).toBeGreaterThanOrEqual(before.title);
        flags(layout).forEach((flag, index) => { expect(flag, `part ${String(index)} at ${at}`).toBeGreaterThanOrEqual(flags(before)[index] ?? 0); });
        before = layout;
      }
    }
  });

  it("drops the art before it cuts the title: below the width the art and the whole text need, the art is gone and the title text stays", () => {
    const need = artLineWidth(VERSION);
    expect(homeLayout(24, need, VERSION, AREAS.length, 0)).toMatchObject({ art: true, title: 2 });
    expect(homeLayout(24, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, title: 2 });
    // With no art to wait for, the blank lines come as soon as the title text is whole and two lines are left.
    expect(homeLayout(13, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, gaps: false });
    expect(homeLayout(14, need - 1, VERSION, AREAS.length, 0)).toMatchObject({ art: false, gaps: true });
    expect(homeLayout(24, 20, VERSION, AREAS.length, 0)).toMatchObject({ art: false, title: 2 });
  });

  it("is not thrown by a height or width that is not a whole number", () => {
    expect(homeLayout(Number.NaN, 80, VERSION, AREAS.length, 0).hints).toBe(false);
    expect(homeLayout(7.9, 80, VERSION, AREAS.length, 0)).toEqual(homeLayout(7, 80, VERSION, AREAS.length, 0));
    expect(homeLayout(24, Number.NaN, VERSION, AREAS.length, 0).art).toBe(false);
  });
});
