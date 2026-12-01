import { describe, expect, it } from "vitest";
import { layoutLines } from "../../test/tui-fixtures.js";
import { DETAILS_HEIGHT, MENU_FRAME_LINES, screenLayout } from "./layout.js";
import type { Layout } from "./layout.js";

const none: Layout = { borders: false, header: false, rule: false, rows: 0, details: false, menuRows: 0, menuFrame: false, status: false, hints: false };

/** Every height from 0 to 20, with what it shows. */
const EXPECTED: [number, Layout][] = [
  [0, none],
  [1, { ...none, hints: true }],
  [2, { ...none, rows: 1, hints: true }],
  [3, { ...none, rows: 1, status: true, hints: true }],
  [4, { ...none, rows: 2, status: true, hints: true }],
  [5, { ...none, borders: true, rows: 1, status: true, hints: true }],
  [6, { borders: true, header: true, rule: false, rows: 1, details: false, menuRows: 0, menuFrame: false, status: true, hints: true }],
  ...[7, 8, 9, 10, 11, 12, 13, 14].map((height): [number, Layout] => [height, { borders: true, header: true, rule: true, rows: height - 6, details: false, menuRows: 0, menuFrame: false, status: true, hints: true }]),
  ...[15, 16, 17, 18, 19, 20].map((height): [number, Layout] => [height, { borders: true, header: true, rule: true, rows: height - 12, details: true, menuRows: 0, menuFrame: false, status: true, hints: true }]),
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

/** Every height from 0 to 20 with the menu open and two targets (the two ways of opening "here"). */
const MENU_EXPECTED: [number, Layout][] = [
  [0, none],
  [1, { ...none, hints: true }],
  [2, { ...none, menuRows: 1, hints: true }],
  [3, { ...none, menuRows: 2, hints: true }],
  [4, { ...none, rows: 1, menuRows: 2, hints: true }],
  [5, { ...none, rows: 1, menuRows: 2, status: true, hints: true }],
  [6, { ...none, rows: 2, menuRows: 2, status: true, hints: true }],
  [7, { ...none, rows: 1, menuRows: 2, menuFrame: true, status: true, hints: true }],
  [8, { ...none, rows: 2, menuRows: 2, menuFrame: true, status: true, hints: true }],
  [9, { ...none, borders: true, rows: 1, menuRows: 2, menuFrame: true, status: true, hints: true }],
  [10, { ...none, borders: true, header: true, rows: 1, menuRows: 2, menuFrame: true, status: true, hints: true }],
  ...Array.from({ length: 10 }, (_, index): [number, Layout] => [
    11 + index, { ...none, borders: true, header: true, rule: true, rows: index + 1, menuRows: 2, menuFrame: true, status: true, hints: true },
  ]),
];

describe("screenLayout with the menu open", () => {
  it.each(MENU_EXPECTED)("at height %i", (height, expected) => {
    expect(screenLayout(height, 2)).toEqual(expected);
  });

  it("takes exactly the height it was given, at every height from 0 and for any number of targets", () => {
    for (const items of [1, 2, 3, 6, 9, 30]) {
      for (let height = 0; height <= 200; height += 1) expect(layoutLines(screenLayout(height, items)), `${items} targets at ${height}`).toBe(height);
    }
  });

  it("never shows the Details box, whatever the height", () => {
    for (let height = 0; height <= 60; height += 1) expect(screenLayout(height, 2).details).toBe(false);
  });

  it("never shows at a smaller height something it hides at a larger one", () => {
    const flags = ["borders", "header", "rule", "menuFrame", "status", "hints"] as const;
    for (const items of [1, 2, 6, 30]) {
      for (let height = 0; height < 80; height += 1) {
        const small = screenLayout(height, items);
        const large = screenLayout(height + 1, items);
        for (const flag of flags) if (small[flag]) expect(large[flag], `${flag} with ${items} targets at ${height}`).toBe(true);
        expect(large.menuRows).toBeGreaterThanOrEqual(small.menuRows);
      }
    }
  });

  it("gives the menu its lines before the Details box, the rule, the header, the borders, and any list row but one", () => {
    // The first height that shows each part, with two targets.
    const firstHeight = (shown: (layout: Layout) => boolean): number => {
      let height = 0;
      while (!shown(screenLayout(height, 2))) height += 1;
      return height;
    };
    const order = [
      firstHeight((layout) => layout.hints),
      firstHeight((layout) => layout.menuRows === 2),
      firstHeight((layout) => layout.rows > 0),
      firstHeight((layout) => layout.status),
      firstHeight((layout) => layout.menuFrame),
      firstHeight((layout) => layout.borders),
      firstHeight((layout) => layout.header),
      firstHeight((layout) => layout.rule),
    ];
    expect(order).toEqual([1, 3, 4, 5, 7, 9, 10, 11]);
  });

  it("shows every target before it shows the list, and the selected line stays reachable when they do not all fit", () => {
    expect(screenLayout(4, 6)).toEqual({ ...none, menuRows: 3, hints: true });
    expect(screenLayout(7, 6)).toEqual({ ...none, menuRows: 6, hints: true });
    expect(screenLayout(8, 6)).toEqual({ ...none, rows: 1, menuRows: 6, hints: true });
  });

  it("frames the menu with two lines", () => {
    expect(MENU_FRAME_LINES).toBe(2);
    expect(screenLayout(24, 2)).toEqual({ ...none, borders: true, header: true, rule: true, rows: 14, menuRows: 2, menuFrame: true, status: true, hints: true });
  });

  it.each([0, -1, Number.NaN])("is the plain layout for %s targets", (items) => {
    expect(screenLayout(24, items)).toEqual(screenLayout(24));
  });

  it.each([-1, Number.NaN, Number.NEGATIVE_INFINITY])("draws nothing at height %s", (height) => {
    expect(screenLayout(height, 2)).toEqual(none);
  });
});
