import { wholeLines } from "../lib/layout.js";

/**
 * The fixed texts that go with one item of a screen (a CLI, a feature, an area): one short line for the description bar, and a longer text for
 * the details popup that `?` opens. Plain data next to the item; a screen draws whatever it is given. The short text is one line of at most
 * `TEXT_MAX_WIDTH` characters. A details line is at most `DETAILS_MAX_WIDTH` characters, so it is whole inside the popup's frame at 80
 * columns. Neither carries a path, except the fixed names of the files Jarbas reads or writes (`status-texts.test.ts` measures them all).
 */
export interface ItemTexts {
  /** What the description bar shows for the focused item: one line, never two. */
  short: string;
  /** The whole explanation, one fixed line per entry (an empty entry is a blank line). */
  details: readonly string[];
}

/** What a details popup needs of the focused item of a screen: its label (the popup's title) and its fixed texts. An area and a setup item already are one. */
export interface DetailsItem {
  label: string;
  texts: ItemTexts;
}

/** The longest short line, so it is whole at 80 columns with the one-column indent. */
export const TEXT_MAX_WIDTH = 78;
/** The longest details line: the popup's frame takes four columns of an 80 column terminal. */
export const DETAILS_MAX_WIDTH = 76;

/** Lines the description bar takes for an item: a divider, the one description line, and a divider; or none for an item with no text. */
export const BAR_ROWS = 3;

export function barRows(texts: ItemTexts | undefined): number {
  return texts === undefined ? 0 : BAR_ROWS;
}

/** Rows of the popup that are not text: its top and bottom border. */
export const POPUP_FRAME_ROWS = 2;
/** Fewest text lines a popup keeps. With less room the details cover the whole screen instead. */
export const MIN_POPUP_TEXT_ROWS = 3;
/** Rows of the full screen view that are not text: the title, a blank line, and the hint line. */
export const FULL_CHROME_ROWS = 3;

/** How the details are shown: as a popup of `rows` rows (borders included) above the hint line, or over the whole screen. `textRows` is how many text lines show. */
export interface DetailsGeometry {
  mode: "popup" | "full";
  rows: number;
  textRows: number;
}

/**
 * Where `lineCount` details lines go on a screen `height` rows tall that keeps a hint line and `optionRows` lines of its own (the options of
 * Setup, the areas of Home). The popup is as tall as the text needs, and no taller than leaves the hint line and every option line. When that
 * is less than `MIN_POPUP_TEXT_ROWS` of text it may take everything but the hint line and one option line (the focused one: the screen's window
 * follows it). When even that is too little the details cover the whole screen.
 */
export function detailsGeometry(height: number, lineCount: number, optionRows: number): DetailsGeometry {
  const whole = wholeLines(height);
  const want = lineCount + POPUP_FRAME_ROWS;
  const least = MIN_POPUP_TEXT_ROWS + POPUP_FRAME_ROWS;
  for (const kept of [1 + optionRows, 2]) {
    const room = whole - kept;
    if (room >= least) {
      const rows = Math.min(want, room);
      return { mode: "popup", rows, textRows: rows - POPUP_FRAME_ROWS };
    }
  }
  return { mode: "full", rows: whole, textRows: Math.max(0, whole - FULL_CHROME_ROWS) };
}

/** The most the details can scroll: the last first-line that still fills the text rows. */
export function detailsMaxScroll(lineCount: number, geometry: DetailsGeometry): number {
  return Math.max(0, lineCount - geometry.textRows);
}

/** The part of the details that is visible: the lines to draw (the last one is `+N more` while there is more below), and whether that is so. */
interface DetailsWindow {
  lines: string[];
  scroll: number;
  more: boolean;
}

/** The lines of `details` that fit in `rows`, from `scroll`. A scroll past the end is brought back, so the last page is always full. */
export function detailsWindow(details: readonly string[], scroll: number, rows: number): DetailsWindow {
  const room = wholeLines(rows);
  const top = Math.max(0, Math.min(scroll, details.length - room));
  const hidden = Math.max(0, details.length - top - room);
  const shown = details.slice(top, top + room);
  // While there is more below, the last row says how many lines are hidden, the one it replaces included.
  const lines = hidden > 0 && room >= 1 ? [...shown.slice(0, room - 1), `+${String(hidden + 1)} more`] : shown;
  return { lines, scroll: top, more: hidden > 0 && room >= 1 };
}

/** The key hints while the details are open. */
export const DETAILS_HINTS = [{ keys: "↑↓ jk", label: "scroll" }, { keys: "?", label: "back" }] as const;
