import { describe, expect, it } from "vitest";
import { promptLayout } from "./turn-on-layout.js";
import type { PromptLayout } from "./turn-on-layout.js";

const none: PromptLayout = { hints: false, title: false, gap: false, lines: 0, notice: false };
const lines = (layout: PromptLayout): number => Number(layout.hints) + Number(layout.title) + Number(layout.gap) + layout.lines + Number(layout.notice);

describe("promptLayout", () => {
  it.each([
    [0, none],
    [1, { ...none, hints: true }],
    [2, { ...none, hints: true, lines: 1 }],
    [3, { ...none, hints: true, lines: 1, title: true }],
    [4, { ...none, hints: true, lines: 2, title: true }],
    [5, { ...none, hints: true, lines: 3, title: true }],
    [6, { hints: true, lines: 3, title: true, gap: true, notice: false }],
    [24, { hints: true, lines: 3, title: true, gap: true, notice: false }],
  ])("with three lines and no notice, at height %i", (height, expected) => {
    expect(promptLayout(height, 3, false)).toEqual(expected);
  });

  it.each([
    [1, { ...none, hints: true }],
    [2, { ...none, hints: true, lines: 1 }],
    [3, { ...none, hints: true, lines: 1, notice: true }],
    [4, { ...none, hints: true, lines: 1, notice: true, title: true }],
    [5, { ...none, hints: true, lines: 2, notice: true, title: true }],
    [6, { ...none, hints: true, lines: 3, notice: true, title: true }],
    [7, { hints: true, lines: 3, notice: true, title: true, gap: true }],
  ])("with three lines and a notice, at height %i: the notice comes before the title", (height, expected) => {
    expect(promptLayout(height, 3, true)).toEqual(expected);
  });

  it("draws the one line of the no-CLI page with its title and the blank line under it", () => {
    expect(promptLayout(4, 1, false)).toEqual({ hints: true, lines: 1, title: true, gap: true, notice: false });
  });

  it.each([[3, false], [3, true], [1, false], [1, true]])("never takes more than the height, never shows at a smaller height what it hides at a larger one (%i lines, notice %s)", (count, notice) => {
    let before = promptLayout(0, count, notice);
    for (let height = 0; height <= 40; height += 1) {
      const layout = promptLayout(height, count, notice);
      expect(lines(layout), `height ${height}`).toBeLessThanOrEqual(height);
      if (height >= 1) expect(layout.hints, `height ${height}`).toBe(true);
      expect(layout.lines, `height ${height}`).toBeGreaterThanOrEqual(before.lines);
      for (const part of ["hints", "title", "gap", "notice"] as const) expect(Number(layout[part]), `${part} at ${height}`).toBeGreaterThanOrEqual(Number(before[part]));
      before = layout;
    }
  });

  it("takes whole lines only: a fraction or a value that is not finite is made safe", () => {
    expect(promptLayout(2.9, 3, false)).toEqual(promptLayout(2, 3, false));
    expect(promptLayout(Number.NaN, 3, false)).toEqual(none);
    expect(promptLayout(-3, 3, false)).toEqual(none);
  });
});
