import { AREAS } from "./areas.js";
import { wholeLines } from "./layout.js";
import { ART_HEIGHT } from "./terminal-art.js";
import { TITLE_LINES, artLineWidth } from "./home-lines.js";
import { INVENTORY_PROVIDERS } from "../inventory/probe.js";

/** What Home draws at one size, top to bottom: the art with the title (or the title alone), the CLI table, the sync line, the areas, and the hint line. */
export interface HomeLayout {
  hints: boolean;
  /** Lines of the areas that fit (of `AREAS.length`). */
  areaRows: number;
  /** Provider rows that fit (of three), and whether the column header fits above them. */
  cliRows: number;
  cliHeader: boolean;
  sync: boolean;
  /** Lines of the title text that fit: 0, the title, or the title and the tagline. */
  title: number;
  /** The art, drawn beside the title text. */
  art: boolean;
  /** A blank line between the title block and the CLI table, and another between the sync line and the areas. */
  gaps: boolean;
  /** The description bar of the focused area, above the key hints. */
  bar: boolean;
}

/**
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hints, the areas,
 * the CLI table (its rows, then its column header), the sync line, the title text (the title, then the tagline), the art, the two blank lines between the blocks, and last
 * the description bar (`barRows` lines, 0 for none). Something hidden at one height is hidden at every smaller one. The art takes
 * `ART_HEIGHT` lines in all, two of which the title text already has beside it, and it is dropped before the title text is cut: when the
 * width is less than the art and the whole text need, the art is not drawn at all. Lines are cut by the screen, never wrapped.
 */
export function homeLayout(height: number, width: number, version: string, areaCount: number = AREAS.length, barRows = 0): HomeLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const areaRows = Math.min(wholeLines(areaCount), left);
  left -= areaRows;
  const cliRows = Math.min(INVENTORY_PROVIDERS.length, left);
  left -= cliRows;
  const cliHeader = cliRows === INVENTORY_PROVIDERS.length && left >= 1;
  left -= Number(cliHeader);
  const sync = cliHeader && left >= 1;
  left -= Number(sync);
  const title = sync ? Math.min(TITLE_LINES, left) : 0;
  left -= title;
  // The art needs the whole title text beside it, and the lines of the art that the text does not already have.
  const artExtra = ART_HEIGHT - TITLE_LINES;
  const artWanted = title === TITLE_LINES && wholeLines(width) >= artLineWidth(version);
  const art = artWanted && left >= artExtra;
  left -= art ? artExtra : 0;
  // The blank lines come after the art when the art can be drawn at this width, so something shown at one height is shown at every greater one.
  const gaps = title > 0 && (art || !artWanted) && left >= 2;
  left -= gaps ? 2 : 0;
  // The description bar is the last thing added: it is the first to go, before a line of the CLI table or an area is.
  const bar = barRows > 0 && gaps && left >= barRows;
  return { hints, areaRows, cliRows, cliHeader, sync, title, art, gaps, bar };
}
