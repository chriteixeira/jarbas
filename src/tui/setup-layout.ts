import { artLineWidth } from "./home-lines.js";
import { wholeLines } from "./layout.js";
import { ART_HEIGHT } from "./terminal-art.js";

/** What the Setup screen draws at one size, top to bottom: the header, the two lists with their headings, the description bar, and the key hints. */
export interface SetupLayout {
  hints: boolean;
  /** Option lines that fit (of `itemCount`). When fewer than all, the screen draws only the option lines, in a window that follows the focus. */
  itemRows: number;
  /** The headings of the two lists and the blank line between them (three lines): drawn only when every option line is. */
  headings: boolean;
  /** The plain title line. On the first start it is the art's own title when the art is drawn. */
  title: boolean;
  /** The description bar of the focused option: its two dividers and its line, dropped together. */
  bar: boolean;
  /** The blank line under the header. */
  gap: boolean;
  /** How many of the welcome block's `WELCOME_TEXT_LINES` text lines show, from the top (0 for none, and always 0 for Settings). From the second line on, a blank line sits after the first. */
  welcome: number;
  /** The art header of the first start, in place of the plain title line, with a blank line under it. */
  art: boolean;
}

/** Lines that the two headings and the blank line between the lists take. */
export const HEADING_LINES = 3;

/** What the first start adds: the welcome block, and the art when the width fits it. Absent for Settings, which has neither. */
export interface SetupHeader {
  width: number;
  version: string;
}

/** Text lines of the welcome block: the title line, and three lines about what Mirante keeps. */
export const WELCOME_TEXT_LINES = 4;

/** Rows that the first `lines` text lines of the welcome block take: the blank line after the first comes with the second. */
export function welcomeRows(lines: number): number {
  return lines + Number(lines >= 2);
}

/** Lines the art takes more than the plain title line it replaces: its own height, less that line, and a blank line under it. */
export const ART_EXTRA_LINES = ART_HEIGHT;

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints, the option lines (all of them), the
 * headings, the title, the description bar (`barRows` lines, 0 for none, dropped whole), the blank line under the title, and on the first
 * start (`header`) the welcome block, a line at a time from the top, and last the art. The art is the first thing dropped, then the welcome block
 * from its last line upward (the title line stays longest), and the description bar goes
 * before an option line does. Something hidden at one height is hidden at every smaller one.
 */
export function setupLayout(height: number, itemCount: number, barRows: number, header?: SetupHeader): SetupLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const itemRows = Math.min(wholeLines(itemCount), left);
  left -= itemRows;
  const headings = itemRows === itemCount && left >= HEADING_LINES;
  left -= headings ? HEADING_LINES : 0;
  const title = headings && left >= 1;
  left -= Number(title);
  const bar = title && barRows > 0 && left >= barRows;
  left -= bar ? barRows : 0;
  // With no bar to draw (no texts, or the popup has its place) the rest follows the title; with one it comes after the bar.
  const gap = title && (barRows === 0 || bar) && left >= 1;
  left -= Number(gap);
  let welcome = 0;
  if (header !== undefined && gap) {
    while (welcome < WELCOME_TEXT_LINES && left >= welcomeRows(welcome + 1) - welcomeRows(welcome)) {
      left -= welcomeRows(welcome + 1) - welcomeRows(welcome);
      welcome += 1;
    }
  }
  const art = welcome === WELCOME_TEXT_LINES && header !== undefined && wholeLines(header.width) >= artLineWidth(header.version) && left >= ART_EXTRA_LINES;
  return { hints, itemRows, headings, title, bar, gap, welcome, art };
}
