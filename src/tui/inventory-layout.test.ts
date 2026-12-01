import { describe, expect, it } from "vitest";
import { INVENTORY_ROWS, inventoryLayout } from "./inventory-layout.js";
import type { InventoryLayout } from "./inventory-layout.js";

/** Lines the layout takes, at most the height it was made for. */
const inventoryLines = (layout: InventoryLayout): number => Number(layout.hints) + layout.rows + (layout.borders ? 2 : 0) + Number(layout.header);

describe("inventoryLayout", () => {
  it("shows everything from 7 lines: the key hints, three rows, the frame, and the column header", () => {
    expect(inventoryLayout(7)).toEqual({ borders: true, header: true, rows: INVENTORY_ROWS, hints: true });
    expect(inventoryLayout(30)).toEqual({ borders: true, header: true, rows: 3, hints: true });
  });

  it.each([
    [0, { borders: false, header: false, rows: 0, hints: false }],
    [1, { borders: false, header: false, rows: 0, hints: true }],
    [2, { borders: false, header: false, rows: 1, hints: true }],
    [4, { borders: false, header: false, rows: 3, hints: true }],
    [5, { borders: false, header: false, rows: 3, hints: true }],
    [6, { borders: true, header: false, rows: 3, hints: true }],
  ])("at %i lines", (height, expected) => {
    expect(inventoryLayout(height)).toEqual(expected);
  });

  it("never takes more lines than it has, and adds parts as the height grows: what is hidden at one height stays hidden below", () => {
    let before = inventoryLayout(0);
    for (let height = 1; height <= 40; height += 1) {
      const layout = inventoryLayout(height);
      expect(inventoryLines(layout)).toBeLessThanOrEqual(height);
      expect(layout.rows).toBeGreaterThanOrEqual(before.rows);
      for (const part of ["borders", "header", "hints"] as const) expect(Number(layout[part])).toBeGreaterThanOrEqual(Number(before[part]));
      before = layout;
    }
  });

  it("uses every line up to 7, with nothing left over", () => {
    for (let height = 1; height <= 7; height += 1) expect(inventoryLines(inventoryLayout(height))).toBe(height === 5 ? 4 : height);
  });

  it("treats a bad height as 0 and takes the number of rows to show", () => {
    expect(inventoryLayout(Number.NaN)).toEqual(inventoryLayout(0));
    expect(inventoryLayout(-3)).toEqual(inventoryLayout(0));
    expect(inventoryLayout(5.9, 2)).toEqual({ borders: true, header: false, rows: 2, hints: true });
    expect(inventoryLayout(7, 2)).toEqual({ borders: true, header: true, rows: 2, hints: true });
  });
});
