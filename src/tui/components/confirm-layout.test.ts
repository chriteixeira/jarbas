import { describe, expect, it } from "vitest";
import { MAX_CARD_WIDTH, MIN_FRAMED_WIDTH, confirmLayout } from "./confirm-layout.js";
import type { ConfirmLayout } from "./confirm-layout.js";

const none: ConfirmLayout = {
  hints: false, question: false, options: false, notice: false, heading: false, title: false, explanation: 0, framed: false,
  optionsGap: false, explanationGap: false, headingGap: false, titleGap: false, cardWidth: 80,
};

/** The booleans of a layout, in the order they are added as the height grows (the explanation lines and the border come where they do). */
const ORDER = ["hints", "question", "options", "notice", "heading", "title", "framed", "optionsGap", "explanationGap", "headingGap", "titleGap"] as const;

/** Lines a layout takes. */
const lines = (layout: ConfirmLayout): number => ORDER.reduce((sum, part) => sum + Number(layout[part]) + (part === "framed" ? Number(layout.framed) : 0), 0) + layout.explanation;

describe("confirmLayout, at 80 columns with two explanation lines and no notice", () => {
  it.each<[number, Partial<ConfirmLayout>]>([
    [0, {}],
    [1, { hints: true }],
    [2, { hints: true, question: true }],
    [3, { hints: true, question: true, options: true }],
    [4, { hints: true, question: true, options: true, heading: true }],
    [5, { hints: true, question: true, options: true, heading: true, title: true }],
    [6, { hints: true, question: true, options: true, heading: true, title: true, explanation: 1 }],
    [7, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2 }],
    [8, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2 }], // The border needs two lines.
    [9, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72 }],
    [10, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72, optionsGap: true }],
    [11, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72, optionsGap: true, explanationGap: true }],
    [12, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72, optionsGap: true, explanationGap: true, headingGap: true }],
    [13, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72, optionsGap: true, explanationGap: true, headingGap: true, titleGap: true }],
    [24, { hints: true, question: true, options: true, heading: true, title: true, explanation: 2, framed: true, cardWidth: 72, optionsGap: true, explanationGap: true, headingGap: true, titleGap: true }],
  ])("at height %i", (height, expected) => {
    expect(confirmLayout(height, 80, { explanation: 2, notice: false })).toEqual({ ...none, ...expected });
  });

  it("adds the failure notice right after the options, before the heading and the title", () => {
    expect(confirmLayout(4, 80, { explanation: 2, notice: true })).toEqual({ ...none, hints: true, question: true, options: true, notice: true });
    expect(confirmLayout(5, 80, { explanation: 2, notice: true })).toEqual({ ...none, hints: true, question: true, options: true, notice: true, heading: true });
  });
});

describe("confirmLayout, the card's width", () => {
  it("is at most 72 columns, and the width less one column at each side when the terminal is narrower, never below the frame's threshold", () => {
    expect(MAX_CARD_WIDTH).toBe(72);
    expect(MIN_FRAMED_WIDTH).toBe(40);
    const widths = (width: number): number => confirmLayout(30, width, { explanation: 2, notice: false }).cardWidth;
    expect(widths(120)).toBe(72);
    expect(widths(74)).toBe(72);
    expect(widths(73)).toBe(71);
    expect(widths(60)).toBe(58);
    expect(widths(40)).toBe(38);
  });

  it("drops the border below 40 columns, draws the lines in the whole width, and gives the two border lines to the blank lines", () => {
    const narrow = confirmLayout(9, 39, { explanation: 2, notice: false });
    expect(narrow).toMatchObject({ framed: false, cardWidth: 39, explanation: 2, optionsGap: true, explanationGap: true });
    expect(confirmLayout(9, 40, { explanation: 2, notice: false })).toMatchObject({ framed: true, cardWidth: 38, optionsGap: false });
  });
});

describe("confirmLayout, at every height and width", () => {
  const SIZES = [{ explanation: 1, notice: false }, { explanation: 2, notice: true }, { explanation: 3, notice: false }, { explanation: 3, notice: true }];
  const widths = Array.from({ length: 101 }, (_unused, index) => 20 + index);
  const heights = Array.from({ length: 41 }, (_unused, index) => index);

  it("never takes more lines than the height, and the hint line is the first thing there is", () => {
    for (const size of SIZES) {
      for (const width of widths) {
        for (const height of heights) {
          const layout = confirmLayout(height, width, size);
          expect(lines(layout), `${height}x${width} ${JSON.stringify(size)}`).toBeLessThanOrEqual(height);
          expect(layout.hints, `${height}x${width}`).toBe(height >= 1);
        }
      }
    }
  });

  it("never shows at a smaller height what it hides at a larger one, at any width", () => {
    for (const size of SIZES) {
      for (const width of widths) {
        let before = confirmLayout(0, width, size);
        for (const height of heights.slice(1)) {
          const layout = confirmLayout(height, width, size);
          const where = `${height}x${width} ${JSON.stringify(size)}`;
          for (const part of ORDER) expect(Number(layout[part]), `${part} at ${where}`).toBeGreaterThanOrEqual(Number(before[part]));
          expect(layout.explanation, where).toBeGreaterThanOrEqual(before.explanation);
          before = layout;
        }
      }
    }
  });

  it("keeps the question and the options longer than everything but the hint line: nothing else shows without them", () => {
    for (const size of SIZES) {
      for (const width of widths) {
        for (const height of heights) {
          const layout = confirmLayout(height, width, size);
          const others = layout.notice || layout.heading || layout.title || layout.explanation > 0 || layout.framed || layout.optionsGap || layout.explanationGap || layout.headingGap || layout.titleGap;
          if (others) expect(layout.hints && layout.question && layout.options, `${height}x${width}`).toBe(true);
        }
      }
    }
  });

  it("adds things in the stated order as the height grows, so they go in the opposite order as it shrinks: the blank lines, the border, the explanation, the page title, and the heading", () => {
    const size = { explanation: 3, notice: false };
    const parts: [string, (layout: ConfirmLayout) => boolean][] = [
      ["hints", (layout) => layout.hints], ["question", (layout) => layout.question], ["options", (layout) => layout.options], ["heading", (layout) => layout.heading],
      ["title", (layout) => layout.title], ["explanation", (layout) => layout.explanation === 3], ["border", (layout) => layout.framed],
      ["optionsGap", (layout) => layout.optionsGap], ["explanationGap", (layout) => layout.explanationGap], ["headingGap", (layout) => layout.headingGap], ["titleGap", (layout) => layout.titleGap],
    ];
    const appearsAt = (width: number, shown: (layout: ConfirmLayout) => boolean): number => heights.find((height) => shown(confirmLayout(height, width, size))) ?? Infinity;
    for (const width of [40, 80, 120]) {
      const order = parts.map(([name, shown]) => [name, appearsAt(width, shown)] as const);
      for (let index = 1; index < order.length; index += 1) expect(order[index]?.[1], `${order[index]?.[0]} after ${order[index - 1]?.[0]} at ${width}`).toBeGreaterThan(order[index - 1]?.[1] ?? Infinity);
    }
    // Narrower than the border's threshold there is no border at all, and the blank lines follow the explanation at once.
    expect(appearsAt(39, (layout) => layout.framed)).toBe(Infinity);
    expect(appearsAt(39, (layout) => layout.optionsGap)).toBe(appearsAt(39, (layout) => layout.explanation === 3) + 1);
  });

  it("takes whole lines only, and nothing from a height or width that is not a number", () => {
    expect(confirmLayout(7.9, 80, SIZES[0] ?? { explanation: 1, notice: false })).toEqual(confirmLayout(7, 80, SIZES[0] ?? { explanation: 1, notice: false }));
    expect(confirmLayout(Number.NaN, 80, { explanation: 2, notice: false })).toEqual({ ...none });
    expect(confirmLayout(-5, 80, { explanation: 2, notice: false })).toEqual({ ...none });
  });
});
