import type { ReactNode } from "react";
import { Box, Text } from "ink";
import { INDENT } from "../lib/indent.js";
import { WORDMARK_COLOR } from "./terminal-art.js";

/** The colour of a card that is not given one: the Jarbas green. */
export const CARD_COLOR = WORDMARK_COLOR;
/** Columns of space between the border and the text, on each side. */
export const CARD_PADDING = 2;

/** Columns of text a card of `width` holds on a line: inside the border and its padding, or after the indent when it has no border. */
export function cardTextWidth(width: number, framed = true): number {
  return Math.max(0, framed ? width - 2 - 2 * CARD_PADDING : width - INDENT.length);
}

interface CardProps {
  /** Outer columns, the border included. A card without a border is drawn after the one-column indent, in the same width. */
  width: number;
  /** A bold line at the top of the card, in the card's colour. */
  heading?: string;
  /** The colour of the border and the heading. */
  color?: string;
  /** False draws the lines alone, with the page's indent and no border: for a terminal that is too small for the frame. */
  framed?: boolean;
  /** The lines of the card, each one line of `cardTextWidth` columns (give them `wrap="truncate"`). */
  children?: ReactNode;
}

/**
 * A panel for a few lines: a rounded border (Ink's own) in `color` with the heading inside it, the lines indented by `CARD_PADDING` columns, at one
 * fixed outer width. It knows nothing of what the lines are. Without the border it draws the same heading and lines at the page's indent. It
 * is one column in from the left, like every line of the terminal frame.
 */
export function Card({ width, heading, color = CARD_COLOR, framed = true, children }: CardProps) {
  const lines = (
    <>
      {heading !== undefined && <Text bold color={color} wrap="truncate">{heading}</Text>}
      {children}
    </>
  );
  if (!framed) {
    return <Box flexDirection="column" width={width} flexShrink={0} paddingLeft={INDENT.length}>{lines}</Box>;
  }
  return (
    <Box flexDirection="column" width={width} flexShrink={0} marginLeft={INDENT.length} borderStyle="round" borderColor={color} paddingX={CARD_PADDING}>
      {lines}
    </Box>
  );
}
