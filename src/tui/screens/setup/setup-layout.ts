import { wholeLines } from "../../lib/layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";

/** What the Setup screen draws at one size, top to bottom: the header, the two lists with their headings, the description bar, and the key hints. */
export interface SetupLayout {
  hints: boolean;
  /** Option lines that fit (of `itemCount`). When fewer than all, the screen draws only the option lines, in a window that follows the focus. */
  itemRows: number;
  /** The headings of the two lists and the blank line between them (three lines): drawn only when every option line is. */
  headings: boolean;
  /** The plain title line. On the first start it is the art's own title when the art is drawn. */
  title: boolean;
  /** The description bar of the focused option: its one line. */
  bar: boolean;
  /** The blank line under the header. */
  gap: boolean;
  /** How many of the welcome block's `WELCOME_TEXT_LINES` text lines show, from the top (0 for none, and always 0 for Settings). */
  welcome: number;
  /** The art header of the first start, in place of the plain title line, with a blank line under it. */
  art: boolean;
  /**
   * The two panels, CLIs and Features, in place of the two headings and the blank line between the lists: both or neither, never one. Their four border
   * lines are one more than those three lines, so they cost one more.
   */
  framed: boolean;
}

/** Lines the two panels add to the unframed lists: four border lines in place of the three lines of the headings and the blank between them. */
export const FRAME_EXTRA_LINES = 1;

/** Lines that the two headings and the blank line between the lists take. */
export const HEADING_LINES = 3;

/** What the first start adds: the welcome block, and the art when the width fits it. Absent for Settings, which has neither. */
interface SetupHeader {
  version: string;
}

/** Text lines of the welcome block: the title line, and three lines about what Jarbas keeps. */
export const WELCOME_TEXT_LINES = 4;

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints, the option lines (all of them), the
 * headings, the title, the description bar (`barRows` lines, 0 for none, dropped whole), the blank line under the title, and on the first
 * start (`header`) the welcome block, a line at a time from the top, then the art (`ART_HEIGHT` lines, in place of the one title line), and last the two panels
 * (`FRAME_EXTRA_LINES` more line than the headings they replace, at `MIN_FRAMED_WIDTH` columns, once everything else shows). The panels are the first thing dropped, then the art, then the welcome block
 * from its last line upward (the title line stays longest), and the description bar goes
 * before an option line does. Something hidden at one height is hidden at every smaller one.
 */
export function setupLayout(height: number, width: number, itemCount: number, barRows: number, header?: SetupHeader): SetupLayout {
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
    while (welcome < WELCOME_TEXT_LINES && left >= 1) {
      left -= 1;
      welcome += 1;
    }
  }
  const art = welcome === WELCOME_TEXT_LINES && header !== undefined && wholeLines(width) >= artLineWidth(header.version) && left >= ART_HEIGHT;
  left -= art ? ART_HEIGHT : 0;
  // The panels come after the last thing the screen can have: the art when the first start has room for it, else the welcome block, else the blank line.
  const artPossible = header !== undefined && wholeLines(width) >= artLineWidth(header.version);
  const everything = gap && (header === undefined || (welcome === WELCOME_TEXT_LINES && (art || !artPossible)));
  const framed = headings && everything && wholeLines(width) >= MIN_FRAMED_WIDTH && left >= FRAME_EXTRA_LINES;
  return { hints, itemRows, headings, title, bar, gap, welcome, art, framed };
}
