import { wholeLines } from "../../lib/layout.js";
import { ART_HEIGHT, artLineWidth } from "../../components/terminal-art.js";
import { TITLE_LINES } from "./home-lines.js";
import { providerSchema } from "../../../catalog/catalog.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";

/** What Home draws at one size, top to bottom: the art header (or the title text alone), the CLI table, the sync line, the areas, and the hint line. */
export interface HomeLayout {
  hints: boolean;
  /** Lines of the areas that fit (of `AREAS.length`). */
  areaRows: number;
  /** The update line (a newer Jarbas), under the title block. */
  update: boolean;
  /** Provider rows that fit (of three), and whether the column header fits above them. */
  cliRows: number;
  cliHeader: boolean;
  /** Usage limit lines that fit (of `limitRows`), under the CLI rows: one per CLI with limits to show. */
  limits: number;
  sync: boolean;
  /** Lines of the title text that fit: 0, the title, or the title and the tagline. */
  title: number;
  /** The art header, in place of the title text. */
  art: boolean;
  /** A blank line between the title block and the CLI table, and another between the sync line and the areas (not drawn when `framed`: the Areas panel stands there). */
  gaps: boolean;
  /** The description bar of the focused area, above the key hints. */
  bar: boolean;
  /**
   * The two panels, Agents (the column header and the CLI rows) and Areas, each with its border (four lines in all): both or neither, never one.
   * They replace the blank line between the sync line and the areas, so they cost `FRAME_EXTRA_LINES` more lines than the unframed page.
   */
  framed: boolean;
}

/** Lines the two panels add to the unframed page: four border lines, less the blank line between the sync line and the areas that the Areas panel replaces. */
export const FRAME_EXTRA_LINES = 3;

/**
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hints, the areas, the
 * update line (`updateRows`, 0 when there is no newer version, so the page is the same as without it; it goes before an area does),
 * the CLI table (its rows, then its column header), the usage limit lines (`limitRows`, 0 when there are none, a line at a time), the sync line, the title text (the title, then the tagline), the art, the two blank lines between the blocks, and last
 * the description bar (`barRows` lines, 0 for none). The panels are the last thing added: only when everything else shows (the bar included when
 * there is one), `FRAME_EXTRA_LINES` lines are left, and the width is `MIN_FRAMED_WIDTH` columns. So they are the first thing to go as the height shrinks,
 * and the unframed page below them is today's, with nothing shown at a smaller height that is hidden at a greater one. Something hidden at one height is hidden at every smaller one. The art header takes
 * `ART_HEIGHT` lines in all, `TITLE_LINES` of which the title text already has, and it is dropped before the title text is cut: when the
 * width is less than the art header needs, the art is not drawn at all. Lines are cut by the screen, never wrapped.
 */
export function homeLayout(height: number, width: number, version: string, areaCount: number, barRows: number, updateRows = 0, limitRows = 0): HomeLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const areaRows = Math.min(wholeLines(areaCount), left);
  left -= areaRows;
  // Everything below needs the update line first when there is one, so the panels, which need everything else, need it too.
  const update = updateRows > 0 && areaRows === wholeLines(areaCount) && left >= 1;
  left -= Number(update);
  const cliRows = Math.min(providerSchema.options.length, left);
  left -= cliRows;
  const cliHeader = cliRows === providerSchema.options.length && left >= 1;
  left -= Number(cliHeader);
  // The usage limit lines come right after the whole CLI table, a line at a time, so they go before any line of it does; the rest needs them all.
  const wantedLimits = wholeLines(limitRows);
  const limits = cliHeader ? Math.min(wantedLimits, left) : 0;
  left -= limits;
  const sync = cliHeader && limits === wantedLimits && left >= 1;
  left -= Number(sync);
  const title = sync ? Math.min(TITLE_LINES, left) : 0;
  left -= title;
  // The art header stands in for the whole title text, so it needs the lines it has beyond the title text.
  const artExtra = ART_HEIGHT - TITLE_LINES;
  const artWanted = title === TITLE_LINES && wholeLines(width) >= artLineWidth(version);
  const art = artWanted && left >= artExtra;
  left -= art ? artExtra : 0;
  // The blank lines come after the art when the art can be drawn at this width, so something shown at one height is shown at every greater one.
  const gaps = title > 0 && (art || !artWanted) && left >= 2;
  left -= gaps ? 2 : 0;
  // The description bar is the last thing added: it is the first to go, before a line of the CLI table or an area is.
  const bar = barRows > 0 && gaps && left >= barRows;
  left -= bar ? barRows : 0;
  const framed = gaps && (bar || barRows === 0) && wholeLines(width) >= MIN_FRAMED_WIDTH && left >= FRAME_EXTRA_LINES;
  return { hints, areaRows, update, cliRows, cliHeader, limits, sync, title, art, gaps, bar, framed };
}
