import { wholeLines } from "./layout.js";

/** What the Skills area has to show: its number of skill rows and of fixed state lines, and the rows the description bar takes (0 for none). */
export interface SkillsSize {
  rows: number;
  states: number;
  barRows: number;
}

/** What the Skills area draws at one height. `rows` is the number of skill rows in the scrolling window. */
export interface SkillsLayout {
  hints: boolean;
  /** The fixed state lines that fit (of `states`), drawn under the rows. */
  states: number;
  /** The column header, above the rows. */
  header: boolean;
  /** The title line. */
  title: boolean;
  /** The description bar of the selected skill: its two dividers and its line, dropped together. */
  bar: boolean;
  /** The blank line under the title. */
  gap: boolean;
  rows: number;
}

/** Rows kept before the description bar is added, so that a row never disappears when the height grows and the bar arrives. */
const MIN_ROWS_BEFORE_BAR = 3;

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints, the state lines (they carry what went
 * wrong, so they come before the rows), one skill row, the column header, the title, two more rows (three in all, or fewer when there are not
 * so many), the description bar (`barRows` lines), the blank line under the title, and then the rest of the skill rows. A part that does not fit
 * leaves the lines below it empty, so something shown at one height is shown at every greater one, and so is every row. The rows scroll in a
 * window that follows the selection, so no row is ever lost for good.
 */
export function skillsLayout(height: number, size: SkillsSize): SkillsLayout {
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
  const gap = settled && left >= 1;
  left -= Number(gap);
  const rows = Math.min(want, Number(first) + more + (settled ? left : 0));
  return { hints, states, header, title, bar, gap, rows };
}
