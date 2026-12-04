import { afterEach, describe, expect, it } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { CARD_COLOR, Card, cardTextWidth } from "./card.js";
import { WORDMARK_COLOR } from "./terminal-art.js";
import { cellWidth } from "../../text.js";

afterEach(() => { cleanup(); });

const lines = (node: React.ReactElement): string[] => {
  const view = render(node);
  return (view.lastFrame() ?? "").split("\n");
};

describe("Card", () => {
  it("defaults to the Jarbas green, the colour of the wordmark, with one definition", () => {
    expect(CARD_COLOR).toBe(WORDMARK_COLOR);
  });

  it("draws a rounded border one column in, at the fixed outer width, with the heading and the lines inside, indented by two columns", () => {
    expect(lines(<Card width={20} heading="Heading"><Text>one</Text><Text> </Text><Text>two</Text></Card>)).toEqual([
      " ╭──────────────────╮",
      " │  Heading         │",
      " │  one             │",
      " │                  │",
      " │  two             │",
      " ╰──────────────────╯",
    ]);
  });

  it("draws no heading line when it has none", () => {
    expect(lines(<Card width={12}><Text>only</Text></Card>)).toEqual([" ╭──────────╮", " │  only    │", " ╰──────────╯"]);
  });

  it("without the border draws the same heading and lines at the page's indent, in the same order", () => {
    expect(lines(<Card width={20} heading="Heading" framed={false}><Text>one</Text><Text>two</Text></Card>)).toEqual([" Heading", " one", " two"]);
  });

  it("cuts a line to the card's text width and never wraps it, framed or not", () => {
    const long = "x".repeat(40);
    const framed = lines(<Card width={20}><Text wrap="truncate">{long}</Text></Card>);
    expect(framed).toHaveLength(3);
    expect(framed[1]).toBe(` │  ${"x".repeat(13)}…  │`);
    const plain = lines(<Card width={20} framed={false}><Text wrap="truncate">{long}</Text></Card>);
    expect(plain).toEqual([` ${"x".repeat(18)}…`]);
    for (const line of [...framed, ...plain]) expect(cellWidth(line)).toBeLessThanOrEqual(21);
  });

  it("says how many columns of text it holds: the width less the border and the padding, or less the indent without the border", () => {
    expect(cardTextWidth(72)).toBe(66);
    expect(cardTextWidth(20)).toBe(14);
    expect(cardTextWidth(3)).toBe(0);
    expect(cardTextWidth(72, false)).toBe(71);
    expect(cardTextWidth(0, false)).toBe(0);
  });
});
