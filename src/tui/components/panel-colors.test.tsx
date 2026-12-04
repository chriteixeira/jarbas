import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { ACCENT_COLOR } from "./accent.js";
import { CARD_COLOR } from "./card.js";
import { DescriptionBar } from "./description-bar.js";
import { Panel } from "./panel.js";
import { ROW_MARK_WIDTH, RowMark } from "./row-mark.js";
import { WORDMARK_COLOR } from "./terminal-art.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const RED = `${ESC}[31m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

describe("the accent colour", () => {
  it("is the Jarbas green, written once: the wordmark and the card are this same constant", () => {
    expect(ACCENT_COLOR).toBe("#6FA86A");
    expect(GREEN).toBe(`${ESC}[38;2;${0x6f};${0xa8};${0x6a}m`);
    expect(WORDMARK_COLOR).toBe(ACCENT_COLOR);
    expect(CARD_COLOR).toBe(ACCENT_COLOR);
  });
});

describe("Panel colours", () => {
  const draw = (color?: string) => (render(<Panel title="Things" right="2 things" width={30} rows={1} framed color={color}><Text>one</Text></Panel>).lastFrame() ?? "").split("\n");

  it("draws the borders and the title in the colour, the title bold, the right-hand text plain, and nothing dim", () => {
    const [top, side, bottom] = draw(ACCENT_COLOR) as [string, string, string];
    expect(top).toBe(`${GREEN}╭─ ${BOLD}Things${ESC}[22m ──────── ${ESC}[39m2 things${GREEN} ─╮${ESC}[39m`);
    expect(side).toBe(`${GREEN}│${ESC}[39m one                        ${GREEN}│${ESC}[39m`);
    expect(bottom).toBe(`${GREEN}╰${"─".repeat(28)}╯${ESC}[39m`);
    expect(strip(draw(ACCENT_COLOR).join("\n"))).toBe(strip(draw().join("\n"))); // The same text and layout as without the colour.
    expect(draw(ACCENT_COLOR).join("\n")).not.toContain(DIM);
  });

  it("keeps the dim borders and the plain title without a colour, for the popup and the menu", () => {
    const [top, side, bottom] = draw() as [string, string, string];
    expect(top).toBe(`${DIM}╭─ ${ESC}[22mThings${DIM} ──────── ${ESC}[22m2 things${DIM} ─╮${ESC}[22m`);
    expect(side).toBe(`${DIM}│${ESC}[22m one                        ${DIM}│${ESC}[22m`);
    expect(bottom).toBe(`${DIM}╰${"─".repeat(28)}╯${ESC}[22m`);
    expect([top, side, bottom].join("")).not.toContain(GREEN);
  });

  it("takes another colour whole, and then draws no green", () => {
    expect(draw("red").join("")).toContain(RED);
    expect(draw("red").join("")).not.toContain(GREEN);
  });
});

describe("RowMark", () => {
  it("is `❯ ` with the mark in the green for the selected row, inside the row's inverse, and two plain spaces for the others", () => {
    const selected = render(<Text inverse><RowMark selected />abc</Text>).lastFrame() ?? "";
    expect(selected).toBe(`${INVERSE}${GREEN}❯${ESC}[39m abc${ESC}[27m`);
    expect(strip(selected)).toBe("❯ abc");
    const other = render(<Text><RowMark selected={false} />abc</Text>).lastFrame() ?? "";
    expect(other).toBe("  abc");
    expect(ROW_MARK_WIDTH).toBe(2);
    expect(strip(selected).indexOf("abc")).toBe(ROW_MARK_WIDTH);
  });
});

describe("DescriptionBar colours", () => {
  it("draws the one line dim, with a code span in the code colour inside it, and no divider", () => {
    const line = render(<DescriptionBar texts={{ short: "Runs `claude` now.", details: [] }} width={40} />).lastFrame() ?? "";
    expect(line).toBe(`${DIM} Runs ${ESC}[36mclaude${ESC}[39m now.${ESC}[22m`);
    expect(strip(line)).toBe(" Runs claude now.");
    expect(strip(line)).not.toContain("─");
  });

  it("draws a failure in red and not dim, in the place of the description", () => {
    const line = render(<DescriptionBar texts={{ short: "Runs it.", details: [] }} notice="It failed." width={40} />).lastFrame() ?? "";
    expect(line).toBe(`${RED} It failed.${ESC}[39m`);
    expect(line).not.toContain(DIM);
  });

  it("is cut to the width, never wrapped", () => {
    const line = render(<DescriptionBar texts={{ short: "A line that is far too long for ten.", details: [] }} width={12} />).lastFrame() ?? "";
    expect(strip(line)).toBe(" A line tha…");
  });
});
