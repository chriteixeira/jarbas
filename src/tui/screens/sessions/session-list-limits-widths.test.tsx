import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/session-list-fixtures.js";
import { limitLevel } from "../../lib/limits.js";
import type { HomeLimit } from "../../lib/limits.js";

afterEach(() => { cleanup(); });

const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
/** The status line of the list as `draw` makes it (10 rows): the line above the key hints. */
const statusRow = (view: { lines: () => string[] }): string => view.lines().at(-2) ?? "";
const claude: HomeLimit = { provider: "claude-code", windows: [{ label: "5h", percent: 85, level: limitLevel(85), reset: "16:30" }] };
const codex: HomeLimit = { provider: "codex", windows: [{ label: "week", percent: 96, level: limitLevel(96) }] };
const LONG_STATUS = "Sync finished. 12 sessions found, 3 added.";

describe("the Sessions list, the status row beside the usage warning at every width", () => {
  it("never draws the status row longer than the width, from 0 to 120 cells, and keeps the frame's height", () => {
    for (const width of [...Array.from({ length: 61 }, (_, index) => index * 2), 47, 49, 63, 65]) { // Every other width, and the edges of the split (the pure function is swept at every width).
      const view = draw({ limits: [claude, codex], width, status: LONG_STATUS });
      expect(strip(statusRow(view)).length, String(width)).toBeLessThanOrEqual(width);
      expect(view.lines(), String(width)).toHaveLength(10);
      cleanup();
    }
  }, 20_000); // 65 draws: slow when the whole suite runs beside it.

  it("never draws the row longer than the width beside what runs either", () => {
    const widths = [...Array.from({ length: 31 }, (_, index) => index * 4), ...Array.from({ length: 9 }, (_, index) => 44 + index), 62, 63, 64, 65];
    for (const width of widths) {
      const view = draw({ limits: [claude, codex], width, progress: LONG_STATUS, active: false });
      expect(strip(statusRow(view)).length, String(width)).toBeLessThanOrEqual(width);
      expect(view.lines(), String(width)).toHaveLength(10);
      cleanup();
    }
  }, 20_000); // 44 draws: slow when the whole suite runs beside it.
});
