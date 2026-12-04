import { wholeLines } from "../../lib/layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";

/** What an inventory area (Skills, MCP servers) has to show: its number of rows and of fixed state lines, and the rows the description bar takes (0 for none). */
interface AreaSize {
  rows: number;
  states: number;
  barRows: number;
}

/** What an inventory area draws at one height and width. `rows` is the number of rows in the scrolling window. */
export interface AreaLayout {
  hints: boolean;
  /** The fixed state lines that fit (of `states`), drawn under the rows. */
  states: number;
  /** The column header, above the rows. */
  header: boolean;
  /** The title: in the top border when `framed`, else a line of its own. */
  title: boolean;
  /** The description bar of the selected row: its one line. */
  bar: boolean;
  /** The blank line under the title line, when there is no frame. */
  gap: boolean;
  /**
   * The rounded frame around the column header and the rows, with the title in its top border and the count at its right. It takes the title line
   * and the line of the blank under it, so it costs exactly what they cost; it needs rows to hold and `MIN_FRAMED_WIDTH` columns.
   */
  framed: boolean;
  rows: number;
}

/** Rows kept before the description bar is added, so that a row never disappears when the height grows and the bar arrives. */
const MIN_ROWS_BEFORE_BAR = 3;

/**
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hints, the state lines (they
 * carry what went wrong, so they come before the rows), one row, the column header, the title, two more rows (three in all, or fewer when there
 * are not so many), the description bar (`barRows` lines), the line that closes the title (the blank line under it, or the bottom border of the
 * frame: the top border is the title line itself, so the frame costs what the title and the blank cost), and the rest of the rows. (The blank
 * line above the description bar is the screen's spacer, not a part.) A part that does not fit leaves the lines below it empty, so something shown at one height is shown at every
 * greater one, and so is every row. The rows scroll in a window that follows the selection, so no row is ever lost for good. The frame is
 * never drawn without rows, or below `MIN_FRAMED_WIDTH` columns: the page then keeps its unframed drawing at every height.
 */
export function areaLayout(height: number, width: number, size: AreaSize): AreaLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const states = Math.min(wholeLines(size.states), left);
  left -= states;
  const want = wholeLines(size.rows);
  const first = want > 0 && left >= 1;
  left -= Number(first);
  const header = first && left >= 1;
  left -= Number(header);
  const title = (first || want === 0) && left >= 1;
  left -= Number(title);
  const base = Math.min(want, MIN_ROWS_BEFORE_BAR);
  const more = first ? Math.min(base - 1, left) : 0;
  left -= more;
  const complete = title && Number(first) + more >= base;
  const wantsBar = size.barRows > 0;
  const bar = complete && wantsBar && left >= size.barRows;
  left -= bar ? size.barRows : 0;
  const settled = complete && (!wantsBar || bar);
  const closing = settled && left >= 1;
  left -= Number(closing);
  const framed = closing && want > 0 && wholeLines(width) >= MIN_FRAMED_WIDTH;
  const gap = closing && !framed;
  const extra = settled ? Math.min(left, want - Number(first) - more) : 0;
  const rows = Number(first) + more + extra;
  return { hints, states, header, title, bar, gap, framed, rows };
}
