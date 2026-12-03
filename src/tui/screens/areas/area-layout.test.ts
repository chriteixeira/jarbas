import { describe, expect, it } from "vitest";
import { areaLayout } from "./area-layout.js";
import type { AreaLayout } from "./area-layout.js";

const BAR = 3;
const used = (layout: AreaLayout): number =>
  Number(layout.hints) + layout.states + Number(layout.header) + Number(layout.title) + (layout.bar ? BAR : 0) + Number(layout.gap) + layout.rows;

describe("areaLayout", () => {
  it("adds the parts in order as the height grows: hints, the state lines, one row, the column header, the title, the description bar, the blank line, and then the rest of the rows", () => {
    const at = (height: number): AreaLayout => areaLayout(height, { rows: 10, states: 2, barRows: BAR });
    expect(at(0)).toEqual({ hints: false, states: 0, header: false, title: false, bar: false, gap: false, rows: 0 });
    expect(at(1)).toMatchObject({ hints: true, states: 0, rows: 0 });
    expect(at(2)).toMatchObject({ states: 1, rows: 0 });
    expect(at(3)).toMatchObject({ states: 2, rows: 0 });
    expect(at(4)).toMatchObject({ rows: 1, header: false });
    expect(at(5)).toMatchObject({ rows: 1, header: true, title: false });
    expect(at(6)).toMatchObject({ rows: 1, title: true });
    expect(at(7)).toMatchObject({ rows: 2, bar: false });
    expect(at(8)).toMatchObject({ rows: 3, bar: false });
    expect(at(10)).toMatchObject({ rows: 3, bar: false }); // The bar needs its three lines: what is left until then stays empty, so no row is taken back when it comes.
    expect(at(11)).toMatchObject({ rows: 3, bar: true, gap: false });
    expect(at(12)).toMatchObject({ rows: 3, bar: true, gap: true });
    expect(at(13)).toMatchObject({ rows: 4 });
    expect(at(19)).toMatchObject({ rows: 10 });
    expect(at(40)).toEqual({ hints: true, states: 2, header: true, title: true, bar: true, gap: true, rows: 10 });
  });

  it("shows a state-only list (a note, nothing to select) with just the title, the blank line and the bar left out when there is no text", () => {
    expect(areaLayout(24, { rows: 0, states: 1, barRows: 0 })).toEqual({ hints: true, states: 1, header: false, title: true, bar: false, gap: true, rows: 0 });
    expect(areaLayout(2, { rows: 0, states: 1, barRows: 0 })).toMatchObject({ states: 1, title: false });
  });

  it("never hides a part at a greater height that is shown at a smaller one, and never takes more lines than there are, at every height", () => {
    for (const size of [{ rows: 0, states: 1, barRows: 0 }, { rows: 15, states: 0, barRows: BAR }, { rows: 40, states: 2, barRows: BAR }, { rows: 1, states: 0, barRows: 0 }]) {
      let before = areaLayout(0, size);
      for (let height = 1; height <= 60; height += 1) {
        const layout = areaLayout(height, size);
        expect(used(layout), `lines used at ${String(height)} for ${JSON.stringify(size)}`).toBeLessThanOrEqual(height);
        expect(layout.states, `states at ${String(height)}`).toBeGreaterThanOrEqual(before.states);
        for (const part of ["hints", "header", "title", "gap"] as const) expect(Number(layout[part]), `${part} at ${String(height)}`).toBeGreaterThanOrEqual(Number(before[part]));
        expect(layout.rows, `rows at ${String(height)}`).toBeLessThanOrEqual(size.rows);
        expect(layout.rows, `rows never fewer than at ${String(height - 1)}`).toBeGreaterThanOrEqual(before.rows);
        expect(Number(layout.bar), `bar at ${String(height)}`).toBeGreaterThanOrEqual(Number(before.bar));
        before = layout;
      }
    }
  });

  it("is not thrown by a height that is not a whole number", () => {
    expect(areaLayout(Number.NaN, { rows: 3, states: 1, barRows: BAR }).hints).toBe(false);
    expect(areaLayout(7.9, { rows: 3, states: 1, barRows: BAR })).toEqual(areaLayout(7, { rows: 3, states: 1, barRows: BAR }));
  });
});
