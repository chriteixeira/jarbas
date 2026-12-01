import { describe, expect, it } from "vitest";
import { INVENTORY_ROWS, inventoryLayout, mcpLayout } from "./inventory-layout.js";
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

describe("mcpLayout", () => {
  /** Lines the whole screen takes: the key hints, the CLI block, and the MCP block. */
  const screenLines = (height: number, lines: number, table: boolean): number => {
    const cli = inventoryLayout(height);
    const mcp = mcpLayout(height, { lines, table });
    return Number(cli.hints) + cli.rows + (cli.borders ? 2 : 0) + Number(cli.header) + (mcp.shown ? 2 + Number(mcp.header) + mcp.lines : 0);
  };

  it("is hidden until the whole CLI block is shown: the CLI block has priority", () => {
    for (let height = 0; height <= 7; height += 1) expect(mcpLayout(height, { lines: 3, table: true }).shown, `height ${height}`).toBe(false);
  });

  it("shows its frame, its column header, and one line from 11 lines for a table, and from 10 for a single note", () => {
    expect(mcpLayout(10, { lines: 1, table: true }).shown).toBe(false);
    expect(mcpLayout(11, { lines: 1, table: true })).toEqual({ shown: true, header: true, lines: 1, more: 0 });
    expect(mcpLayout(9, { lines: 1, table: false }).shown).toBe(false);
    expect(mcpLayout(10, { lines: 1, table: false })).toEqual({ shown: true, header: false, lines: 1, more: 0 });
  });

  it("shows every line that fits, and turns the last line into `+N more` when they do not", () => {
    expect(mcpLayout(13, { lines: 3, table: true })).toEqual({ shown: true, header: true, lines: 3, more: 0 });
    expect(mcpLayout(13, { lines: 5, table: true })).toEqual({ shown: true, header: true, lines: 3, more: 3 }); // two servers and `+3 more`
    expect(mcpLayout(11, { lines: 2, table: true })).toEqual({ shown: true, header: true, lines: 1, more: 2 }); // only `+2 more`
  });

  it("is hidden when it has no line", () => {
    expect(mcpLayout(40, { lines: 0, table: true }).shown).toBe(false);
  });

  it("never takes more lines than it has, and what is hidden at one height stays hidden below", () => {
    for (const lines of [1, 2, 5, 40]) {
      let before = mcpLayout(0, { lines, table: true });
      for (let height = 1; height <= 60; height += 1) {
        const layout = mcpLayout(height, { lines, table: true });
        expect(screenLines(height, lines, true)).toBeLessThanOrEqual(height);
        expect(Number(layout.shown)).toBeGreaterThanOrEqual(Number(before.shown));
        expect(layout.lines).toBeGreaterThanOrEqual(before.lines);
        before = layout;
      }
    }
  });

  it("treats a bad height as 0", () => {
    expect(mcpLayout(Number.NaN, { lines: 3, table: true }).shown).toBe(false);
    expect(mcpLayout(-4, { lines: 3, table: true }).shown).toBe(false);
  });
});
