import { describe, expect, it } from "vitest";
import { BOUNDARY_HEIGHTS } from "../../../../../test/tui-fixtures.js";
import { folderDialogLayout } from "./folder-dialog-layout.js";
import type { FolderDialogLayout } from "./folder-dialog-layout.js";

/** The lines a layout takes, top to bottom, as the dialog draws them. */
function used(layout: FolderDialogLayout): number {
  return [layout.hints, layout.title, layout.titleGap, layout.heading, layout.headingGap, layout.intro, layout.notice].filter(Boolean).length
    + layout.rows + (layout.framed ? 2 : 0);
}

describe("folderDialogLayout", () => {
  it("draws everything at 80 by 24 for a few lines: the title, its gap, the framed card with the folder, its gap, what to pick, and every line", () => {
    expect(folderDialogLayout(24, 80, { rows: 4, notice: false })).toEqual({
      hints: true, title: true, titleGap: true, heading: true, headingGap: true, intro: true, rows: 4, notice: false, framed: true, cardWidth: 72,
    });
  });

  it("adds the parts in order as the height grows: hints, the first line, the refusal, the folder, the title, what to pick, three lines, the border, the gaps, the rest", () => {
    const at = (height: number) => folderDialogLayout(height, 80, { rows: 10, notice: true });
    expect(at(1)).toMatchObject({ hints: true, rows: 0, notice: false, heading: false });
    expect(at(2)).toMatchObject({ rows: 1, notice: false });
    expect(at(3)).toMatchObject({ rows: 1, notice: true, heading: false });
    expect(at(6)).toMatchObject({ rows: 1, heading: true, title: true, intro: true, framed: false });
    expect(at(8)).toMatchObject({ rows: 3, framed: false });
    expect(at(10)).toMatchObject({ rows: 3, framed: true, headingGap: false });
    expect(at(12)).toMatchObject({ rows: 3, framed: true, headingGap: true, titleGap: true });
    expect(at(13)).toMatchObject({ rows: 4 });
    expect(at(40)).toMatchObject({ rows: 10 });
  });

  it("never uses more lines than it has, and keeps at every greater height what it shows at one, for each width", () => {
    for (const width of [30, 39, 40, 80]) {
      let before: FolderDialogLayout | undefined;
      for (const height of [...BOUNDARY_HEIGHTS, 0, 1, 2, 5, 9, 11, 30]) {
        const layout = folderDialogLayout(height, width, { rows: 22, notice: true });
        expect(used(layout), `${width}x${height}`).toBeLessThanOrEqual(Math.max(0, height));
      }
      for (let height = 0; height <= 40; height += 1) {
        const layout = folderDialogLayout(height, width, { rows: 22, notice: true });
        if (before !== undefined) {
          for (const key of ["hints", "title", "heading", "intro", "notice", "framed"] as const) {
            if (before[key]) expect(layout[key], `${key} at ${width}x${height}`).toBe(true);
          }
          expect(layout.rows).toBeGreaterThanOrEqual(before.rows);
        }
        before = layout;
      }
    }
  });

  it("has no border below 40 columns, and its card then takes the whole width", () => {
    expect(folderDialogLayout(24, 39, { rows: 3, notice: false })).toMatchObject({ framed: false, cardWidth: 39, headingGap: true, titleGap: true });
    expect(folderDialogLayout(24, 40, { rows: 3, notice: false })).toMatchObject({ framed: true, cardWidth: 38 });
  });
});
