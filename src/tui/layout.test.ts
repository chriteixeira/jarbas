import { describe, expect, it } from "vitest";
import { DETAILS_HEIGHT, layoutLines, screenLayout } from "./layout.js";
import type { Layout } from "./layout.js";

const none: Layout = { borders: false, header: false, rule: false, rows: 0, details: false, status: false, hints: false };

/** Every height from 0 to 20, with what it shows. */
const EXPECTED: [number, Layout][] = [
  [0, none],
  [1, { ...none, hints: true }],
  [2, { ...none, rows: 1, hints: true }],
  [3, { ...none, rows: 1, status: true, hints: true }],
  [4, { ...none, rows: 2, status: true, hints: true }],
  [5, { ...none, borders: true, rows: 1, status: true, hints: true }],
  [6, { borders: true, header: true, rule: false, rows: 1, details: false, status: true, hints: true }],
  ...[7, 8, 9, 10, 11, 12, 13, 14].map((height): [number, Layout] => [height, { borders: true, header: true, rule: true, rows: height - 6, details: false, status: true, hints: true }]),
  ...[15, 16, 17, 18, 19, 20].map((height): [number, Layout] => [height, { borders: true, header: true, rule: true, rows: height - 12, details: true, status: true, hints: true }]),
];

describe("screenLayout", () => {
  it.each(EXPECTED)("at height %i", (height, expected) => {
    expect(screenLayout(height)).toEqual(expected);
  });

  it("always takes exactly the height it was given", () => {
    for (let height = 0; height <= 200; height += 1) expect(layoutLines(screenLayout(height))).toBe(height);
  });

  it("never shows at a smaller height something it hides at a larger one", () => {
    const flags = ["borders", "header", "rule", "details", "status", "hints"] as const;
    for (let height = 0; height < 60; height += 1) {
      const small = screenLayout(height);
      const large = screenLayout(height + 1);
      for (const flag of flags) if (small[flag]) expect(large[flag]).toBe(true);
    }
  });

  it("hides the Details box first, then the rule, then the header, then the borders, then the status line, then the last row", () => {
    const firstHeight = (shown: (layout: Layout) => boolean): number => {
      let height = 0;
      while (!shown(screenLayout(height))) height += 1;
      return height;
    };
    const order = [
      firstHeight((layout) => layout.hints),
      firstHeight((layout) => layout.rows > 0),
      firstHeight((layout) => layout.status),
      firstHeight((layout) => layout.borders),
      firstHeight((layout) => layout.header),
      firstHeight((layout) => layout.rule),
      firstHeight((layout) => layout.details),
    ];
    expect(order).toEqual([1, 2, 3, 5, 6, 7, 15]);
  });

  it("drops the rule before the header and never leaves the list without a row once it has one", () => {
    expect(screenLayout(6)).toMatchObject({ header: true, rule: false, rows: 1 });
    for (let height = 5; height <= 200; height += 1) expect(screenLayout(height).rows).toBeGreaterThanOrEqual(1);
  });

  it("keeps at least three list rows next to the Details box", () => {
    expect(screenLayout(14)).toMatchObject({ details: false, rows: 8 });
    expect(screenLayout(15)).toMatchObject({ details: true, rows: 3 });
    expect(screenLayout(24)).toMatchObject({ details: true, rows: 12 });
    expect(screenLayout(30)).toMatchObject({ details: true, rows: 18 });
    expect(DETAILS_HEIGHT).toBe(6);
  });

  it.each([-1, -100, Number.NaN, Number.NEGATIVE_INFINITY])("draws nothing for %s", (height) => {
    expect(screenLayout(height)).toEqual(none);
  });

  it("rounds a fractional height down", () => {
    expect(screenLayout(5.9)).toEqual(screenLayout(5));
  });
});
