import { describe, expect, it } from "vitest";
import { areaLayout } from "./area-layout.js";
import type { AreaLayout } from "./area-layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";

const BAR = 1;
/** Lines a layout takes: the title line is the top border when framed, and the blank under it is the bottom border. */
const used = (layout: AreaLayout): number =>
  Number(layout.hints) + layout.states + Number(layout.header) + Number(layout.title) + (layout.bar ? BAR : 0) + Number(layout.gap) + Number(layout.framed) + layout.rows;

const SIZES = [
  { rows: 0, states: 1, barRows: 0 }, { rows: 15, states: 0, barRows: BAR }, { rows: 40, states: 2, barRows: BAR }, { rows: 1, states: 0, barRows: 0 },
  { rows: 4, states: 1, barRows: BAR }, { rows: 2, states: 3, barRows: BAR },
] as const;

describe("areaLayout", () => {
  it("adds the parts in order as the height grows: hints, the state lines, one row, the column header, the title, two more rows, the description bar, the line that closes the title, and then the rest of the rows", () => {
    const at = (height: number): AreaLayout => areaLayout(height, 80, { rows: 10, states: 2, barRows: BAR });
    expect(at(0)).toEqual({ hints: false, states: 0, header: false, title: false, bar: false, gap: false, framed: false, rows: 0 });
    expect(at(1)).toMatchObject({ hints: true, states: 0, rows: 0 });
    expect(at(2)).toMatchObject({ states: 1, rows: 0 });
    expect(at(3)).toMatchObject({ states: 2, rows: 0 });
    expect(at(4)).toMatchObject({ rows: 1, header: false });
    expect(at(5)).toMatchObject({ rows: 1, header: true, title: false });
    expect(at(6)).toMatchObject({ rows: 1, title: true });
    expect(at(7)).toMatchObject({ rows: 2, bar: false });
    expect(at(8)).toMatchObject({ rows: 3, bar: false });
    expect(at(9)).toMatchObject({ rows: 3, bar: true, gap: false, framed: false }); // The bar is one line: it comes at once when the three rows are there.
    expect(at(10)).toMatchObject({ rows: 3, bar: true, gap: false, framed: true }); // The frame takes the title line and the one after the bar.
    expect(at(11)).toMatchObject({ rows: 4, framed: true });
    expect(at(17)).toMatchObject({ rows: 10 });
    expect(at(40)).toEqual({ hints: true, states: 2, header: true, title: true, bar: true, gap: false, framed: true, rows: 10 });
  });

  it("is today's unframed drawing, with the blank line under the title, below the width the border needs, at every height", () => {
    const narrow = (height: number): AreaLayout => areaLayout(height, MIN_FRAMED_WIDTH - 1, { rows: 10, states: 2, barRows: BAR });
    expect(narrow(9)).toMatchObject({ rows: 3, bar: true, gap: false, framed: false });
    expect(narrow(10)).toMatchObject({ rows: 3, bar: true, gap: true, framed: false });
    expect(narrow(11)).toMatchObject({ rows: 4, gap: true, framed: false });
    expect(areaLayout(10, MIN_FRAMED_WIDTH, { rows: 10, states: 2, barRows: BAR })).toMatchObject({ gap: false, framed: true });
  });

  it("frames the same lines at every width from the border's minimum: only the line that closes the title changes", () => {
    for (let width = MIN_FRAMED_WIDTH; width <= 120; width += 1) {
      expect(areaLayout(24, width, { rows: 4, states: 1, barRows: BAR }), `width ${String(width)}`).toEqual({ hints: true, states: 1, header: true, title: true, bar: true, gap: false, framed: true, rows: 4 });
    }
  });

  it("shows a state-only list (a note, nothing to select) with just the title and the blank line under it, never a frame, and the bar left out when there is no text", () => {
    expect(areaLayout(24, 80, { rows: 0, states: 1, barRows: 0 })).toEqual({ hints: true, states: 1, header: false, title: true, bar: false, gap: true, framed: false, rows: 0 });
    expect(areaLayout(2, 80, { rows: 0, states: 1, barRows: 0 })).toMatchObject({ states: 1, title: false });
  });

  it("leaves a short list without a bar its rows and the frame as soon as they fit: the hints, the row, the header, and the two border lines", () => {
    const at = (height: number): AreaLayout => areaLayout(height, 80, { rows: 1, states: 0, barRows: 0 });
    expect(at(5)).toMatchObject({ rows: 1, header: true, title: true, framed: true, gap: false });
    expect(at(4)).toMatchObject({ rows: 1, header: true, title: true, framed: false, gap: false });
    expect(at(3)).toMatchObject({ rows: 1, header: true, title: false });
  });

  it("never takes more lines than there are, never frames below the border's minimum width or without rows, and never hides a part at a greater height that is shown at a smaller one, at every height from 0 to 40 and width from 20 to 120", () => {
    for (const size of SIZES) {
      for (let width = 20; width <= 120; width += 1) {
        let before = areaLayout(0, width, size);
        for (let height = 1; height <= 40; height += 1) {
          const layout = areaLayout(height, width, size);
          const at = `${String(height)}x${String(width)} for ${JSON.stringify(size)}`;
          expect(used(layout), `lines used at ${at}`).toBeLessThanOrEqual(height);
          expect(layout.framed && layout.gap, `frame and blank together at ${at}`).toBe(false);
          if (layout.framed) {
            expect(width, `frame width at ${at}`).toBeGreaterThanOrEqual(MIN_FRAMED_WIDTH);
            expect(size.rows, `frame without rows at ${at}`).toBeGreaterThan(0);
            expect(layout.header && layout.title && layout.rows > 0, `frame holds the header and rows at ${at}`).toBe(true);
          }
          expect(layout.states, `states at ${at}`).toBeGreaterThanOrEqual(before.states);
          for (const part of ["hints", "header", "title", "bar"] as const) expect(Number(layout[part]), `${part} at ${at}`).toBeGreaterThanOrEqual(Number(before[part]));
          expect(Number(layout.framed || layout.gap), `the line that closes the title at ${at}`).toBeGreaterThanOrEqual(Number(before.framed || before.gap));
          expect(layout.rows, `rows at ${at}`).toBeLessThanOrEqual(size.rows);
          expect(layout.rows, `rows never fewer than at the height before ${at}`).toBeGreaterThanOrEqual(before.rows);
          before = layout;
        }
      }
    }
  });

  it("is not thrown by a height or a width that is not a whole number", () => {
    const size = { rows: 3, states: 1, barRows: BAR };
    expect(areaLayout(Number.NaN, 80, size).hints).toBe(false);
    expect(areaLayout(7.9, 80, size)).toEqual(areaLayout(7, 80, size));
    expect(areaLayout(24, Number.NaN, size).framed).toBe(false);
    expect(areaLayout(24, 40.9, size)).toEqual(areaLayout(24, 40, size));
  });
});
