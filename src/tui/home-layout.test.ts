import { describe, expect, it } from "vitest";
import { homeLayout } from "./home-layout.js";
import type { HomeLayout } from "./home-layout.js";
import { artLineWidth } from "./home-lines.js";
import { ART_HEIGHT } from "./terminal-art.js";

const VERSION = "0.0.0";
/** The lines a layout takes: the art block holds the two title lines beside it. */
const used = (layout: HomeLayout): number =>
  Number(layout.hints) + layout.areaRows + layout.cliRows + Number(layout.cliHeader) + Number(layout.sync) + (layout.art ? ART_HEIGHT : layout.title) + (layout.gaps ? 2 : 0);

describe("homeLayout", () => {
  it("adds the parts in order as the height grows: hints, areas, CLI rows, column header, sync line, title, tagline, art, and the blank lines last", () => {
    const at = (height: number): HomeLayout => homeLayout(height, 80, VERSION);
    expect(at(0)).toEqual({ hints: false, areaRows: 0, cliRows: 0, cliHeader: false, sync: false, title: 0, art: false, gaps: false });
    expect(at(1)).toMatchObject({ hints: true, areaRows: 0 });
    expect(at(2)).toMatchObject({ areaRows: 1, cliRows: 0 });
    expect(at(3)).toMatchObject({ areaRows: 2, cliRows: 0 });
    expect(at(4)).toMatchObject({ cliRows: 1, cliHeader: false });
    expect(at(6)).toMatchObject({ cliRows: 3, cliHeader: false });
    expect(at(7)).toMatchObject({ cliHeader: true, sync: false });
    expect(at(8)).toMatchObject({ sync: true, title: 0 });
    expect(at(9)).toMatchObject({ title: 1, art: false });
    expect(at(10)).toMatchObject({ title: 2, art: false });
    expect(at(12)).toMatchObject({ title: 2, art: false, gaps: false });
    expect(at(13)).toMatchObject({ title: 2, art: true, gaps: false });
    expect(at(15)).toMatchObject({ art: true, gaps: true });
    expect(at(24)).toEqual({ hints: true, areaRows: 2, cliRows: 3, cliHeader: true, sync: true, title: 2, art: true, gaps: true });
  });

  it("never hides at a greater height what is shown at a smaller one, and never takes more lines than there are, at every height", () => {
    const flags = (layout: HomeLayout): number[] => [layout.hints, layout.cliHeader, layout.sync, layout.art, layout.gaps].map(Number);
    let before = homeLayout(0, 80, VERSION);
    for (let height = 1; height <= 40; height += 1) {
      const layout = homeLayout(height, 80, VERSION);
      expect(used(layout), `lines used at height ${String(height)}`).toBeLessThanOrEqual(height);
      expect(layout.areaRows, `areas at ${String(height)}`).toBeGreaterThanOrEqual(before.areaRows);
      expect(layout.cliRows, `CLI rows at ${String(height)}`).toBeGreaterThanOrEqual(before.cliRows);
      expect(layout.title, `title at ${String(height)}`).toBeGreaterThanOrEqual(before.title);
      flags(layout).forEach((flag, index) => { expect(flag, `part ${String(index)} at ${String(height)}`).toBeGreaterThanOrEqual(flags(before)[index] ?? 0); });
      before = layout;
    }
  });

  it("drops the art before it cuts the title: below the width the art and the whole text need, the art is gone and the title text stays", () => {
    const need = artLineWidth(VERSION);
    expect(homeLayout(24, need, VERSION)).toMatchObject({ art: true, title: 2 });
    expect(homeLayout(24, need - 1, VERSION)).toMatchObject({ art: false, title: 2 });
    // With no art to wait for, the blank lines come as soon as the title text is whole and two lines are left.
    expect(homeLayout(12, need - 1, VERSION)).toMatchObject({ art: false, gaps: true });
    expect(homeLayout(24, 20, VERSION)).toMatchObject({ art: false, title: 2 });
  });

  it("is not thrown by a height or width that is not a whole number", () => {
    expect(homeLayout(Number.NaN, 80, VERSION).hints).toBe(false);
    expect(homeLayout(7.9, 80, VERSION)).toEqual(homeLayout(7, 80, VERSION));
    expect(homeLayout(24, Number.NaN, VERSION).art).toBe(false);
  });
});
