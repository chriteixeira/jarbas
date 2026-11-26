/** Lines of the Details box: its top border, four fields, and its bottom border. */
export const DETAILS_HEIGHT = 6;
/** List rows the Sessions box keeps before the Details box is shown under it. */
export const MIN_ROWS_WITH_DETAILS = 3;
/** Lines the menu's frame takes: its top border (with the title) and its bottom border. */
export const MENU_FRAME_LINES = 2;

/** What the screen draws at one height, top to bottom. `rows` is the number of list rows. */
export interface Layout {
  /** The Sessions box frame: its drawn top line (title and counter) and its bottom border. */
  borders: boolean;
  header: boolean;
  /** The dim line under the column header. */
  rule: boolean;
  rows: number;
  details: boolean;
  /** Lines of the "Open in" menu's content that fit: 0 when it is closed (or when no line is left for it). */
  menuRows: number;
  /** The menu's frame (its titled top border and its bottom border) around the content. */
  menuFrame: boolean;
  /** The status line, which is also the search line while searching. */
  status: boolean;
  hints: boolean;
}

const wholeLines = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);

/** The parts of the list that are not rows, each with the lines it costs, in the order they are added as the height grows. */
const LIST_PARTS = [
  { part: "row", cost: 1 },
  { part: "status", cost: 1 },
  { part: "menuFrame", cost: MENU_FRAME_LINES },
  { part: "borders", cost: 2 },
  { part: "header", cost: 1 },
  { part: "rule", cost: 1 },
] as const;

/** The layout while the menu is open: the menu is given its lines before the list gets anything but the key hints. */
function menuLayout(lines: number, menuItems: number): Layout {
  const hints = lines >= 1;
  let left = lines - Number(hints);
  const menuRows = Math.min(menuItems, left);
  left -= menuRows;
  const shown = { row: false, status: false, menuFrame: false, borders: false, header: false, rule: false };
  for (const { part, cost } of LIST_PARTS) {
    if (left < cost) break;
    shown[part] = true;
    left -= cost;
  }
  // What is left after the parts goes to more list rows.
  const rows = shown.row ? 1 + left : 0;
  return { borders: shown.borders, header: shown.header, rule: shown.rule, rows, details: false, menuRows, menuFrame: shown.menuFrame, status: shown.status, hints };
}

/**
 * What fits in `height` lines, always exactly `height` lines (none below 1). As the height shrinks
 * the parts go in a fixed order: the Details box (below 15 lines), the rule under the header (below
 * 7), the column header (below 6), the borders of the Sessions box (below 5), the status line (below
 * 3), the last list row (below 2), and the key hints last (below 1). Something hidden at one height is hidden at every smaller height.
 *
 * `menuItems` is the number of lines the "Open in" menu needs (0 when it is closed). While it is open
 * the Details box is never shown and the menu takes its place under the list. As the height grows
 * the parts are added in this order: the key hints, the menu's items (when they do not all fit the
 * menu gets every line above the hints and the list nothing), one list row, the status line, the
 * menu's frame, the Sessions box borders, the column header, and the rule. Lines left after that go
 * to more list rows. The same hidden-stays-hidden rule holds.
 */
export function screenLayout(height: number, menuItems = 0): Layout {
  const lines = wholeLines(height);
  const items = wholeLines(menuItems);
  if (items > 0) return menuLayout(lines, items);
  const hints = lines >= 1;
  const status = lines >= 3;
  const borders = lines >= 5;
  const header = lines >= 6;
  const rule = lines >= 7;
  const fixed = Number(hints) + Number(status) + (borders ? 2 : 0) + Number(header) + Number(rule);
  const details = lines - fixed - DETAILS_HEIGHT >= MIN_ROWS_WITH_DETAILS;
  const rows = Math.max(0, lines - fixed - (details ? DETAILS_HEIGHT : 0));
  return { borders, header, rule, rows, details, menuRows: 0, menuFrame: false, status, hints };
}

/** Lines the layout takes: equal to the height it was made for. */
export function layoutLines(layout: Layout): number {
  return (layout.borders ? 2 : 0) + Number(layout.header) + Number(layout.rule) + layout.rows + (layout.details ? DETAILS_HEIGHT : 0)
    + layout.menuRows + (layout.menuFrame ? MENU_FRAME_LINES : 0) + Number(layout.status) + Number(layout.hints);
}
