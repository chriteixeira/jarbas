import { describe, expect, it } from "vitest";
import { mcpLayout } from "./mcp-layout.js";
import type { McpLayout } from "./mcp-layout.js";

const used = (layout: McpLayout): number => Number(layout.hints) + (layout.framed ? 2 : 0) + Number(layout.header) + layout.lines;

describe("mcpLayout", () => {
  it("shows the hints first, then the lines, then the frame and the column header, for a table of five servers", () => {
    const table = { lines: 5, table: true };
    expect(mcpLayout(0, table)).toEqual({ hints: false, framed: false, header: false, lines: 0, more: 0 });
    expect(mcpLayout(1, table)).toEqual({ hints: true, framed: false, header: false, lines: 0, more: 0 });
    expect(mcpLayout(2, table)).toEqual({ hints: true, framed: false, header: false, lines: 1, more: 5 });
    expect(mcpLayout(3, table)).toEqual({ hints: true, framed: false, header: false, lines: 2, more: 4 });
    expect(mcpLayout(5, table)).toEqual({ hints: true, framed: false, header: false, lines: 4, more: 2 });
    // The frame comes once it leaves three lines of content (or all of them, when there are fewer), and takes the header with it.
    expect(mcpLayout(6, table)).toEqual({ hints: true, framed: true, header: true, lines: 2, more: 4 });
    expect(mcpLayout(8, table)).toEqual({ hints: true, framed: true, header: true, lines: 4, more: 2 });
    expect(mcpLayout(9, table)).toEqual({ hints: true, framed: true, header: true, lines: 5, more: 0 });
  });

  it("frames a single line (a fixed text, not a table) once the frame and the line fit, and never gives it a header", () => {
    const note = { lines: 1, table: false };
    expect(mcpLayout(3, note)).toMatchObject({ framed: false, lines: 1, more: 0 });
    expect(mcpLayout(4, note)).toEqual({ hints: true, framed: true, header: false, lines: 1, more: 0 });
  });

  it("makes the last line `+N more` where N counts every line that is not drawn, and says nothing when all fit", () => {
    expect(mcpLayout(8, { lines: 10, table: false })).toEqual({ hints: true, framed: true, header: false, lines: 5, more: 6 });
    expect(mcpLayout(24, { lines: 10, table: false })).toMatchObject({ lines: 10, more: 0 });
  });

  it("never takes more lines than there are, at every height", () => {
    for (const size of [{ lines: 1, table: false }, { lines: 2, table: true }, { lines: 30, table: true }]) {
      for (let height = 0; height <= 40; height += 1) {
        expect(used(mcpLayout(height, size)), `${JSON.stringify(size)} at ${String(height)}`).toBeLessThanOrEqual(height);
      }
    }
  });

  it("is not thrown by a height that is not a whole number", () => {
    expect(mcpLayout(Number.NaN, { lines: 3, table: true }).hints).toBe(false);
    expect(mcpLayout(9.9, { lines: 5, table: true })).toEqual(mcpLayout(9, { lines: 5, table: true }));
  });
});
