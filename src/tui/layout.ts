/** Lines of the Details box: its top border, four fields, and its bottom border. */
export const DETAILS_HEIGHT = 6;
/** List rows the Sessions box keeps before the Details box is shown under it. */
export const MIN_ROWS_WITH_DETAILS = 3;

/** What the screen draws at one height, top to bottom. `rows` is the number of list rows. */
export interface Layout {
  /** The Sessions box frame: its drawn top line (title and counter) and its bottom border. */
  borders: boolean;
  header: boolean;
  /** The dim line under the column header. */
  rule: boolean;
  rows: number;
  details: boolean;
  /** The status line, which is also the search line while searching. */
  status: boolean;
  hints: boolean;
}

/**
 * What fits in `height` lines, always exactly `height` lines (none below 1). As the height shrinks
 * the parts go in a fixed order: the Details box (below 15 lines), the rule under the header (below
 * 7), the column header (below 6), the borders of the Sessions box (below 5), the status line (below
 * 3), the last list row (below 2), and the key hints last (below 1). Something hidden at one height is hidden at every smaller height.
 */
export function screenLayout(height: number): Layout {
  const lines = Number.isFinite(height) ? Math.max(0, Math.floor(height)) : 0;
  const hints = lines >= 1;
  const status = lines >= 3;
  const borders = lines >= 5;
  const header = lines >= 6;
  const rule = lines >= 7;
  const fixed = Number(hints) + Number(status) + (borders ? 2 : 0) + Number(header) + Number(rule);
  const details = lines - fixed - DETAILS_HEIGHT >= MIN_ROWS_WITH_DETAILS;
  const rows = Math.max(0, lines - fixed - (details ? DETAILS_HEIGHT : 0));
  return { borders, header, rule, rows, details, status, hints };
}

/** Lines the layout takes: equal to the height it was made for. */
export function layoutLines(layout: Layout): number {
  return (layout.borders ? 2 : 0) + Number(layout.header) + Number(layout.rule) + layout.rows + (layout.details ? DETAILS_HEIGHT : 0)
    + Number(layout.status) + Number(layout.hints);
}
