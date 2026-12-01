/** One row per provider: Claude Code, Codex, OpenCode. */
export const INVENTORY_ROWS = 3;

/** What the Inventory screen draws at one height, top to bottom. `rows` is the number of provider rows. */
export interface InventoryLayout {
  /** The Inventory box frame: its drawn top line (title) and its bottom border. */
  borders: boolean;
  /** The column header, inside the frame. */
  header: boolean;
  rows: number;
  hints: boolean;
}

const wholeLines = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints,
 * the provider rows (one line each), the frame (two lines), and the column header, so something hidden
 * at one height is hidden at every smaller one. Lines left after that stay empty, between the box and
 * the hints. The parts never take more than `height` lines.
 */
export function inventoryLayout(height: number, rowCount = INVENTORY_ROWS): InventoryLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const rows = Math.min(wholeLines(rowCount), left);
  left -= rows;
  const borders = rows === wholeLines(rowCount) && left >= 2;
  left -= borders ? 2 : 0;
  const header = borders && left >= 1;
  return { borders, header, rows, hints };
}

/** Lines the layout takes, at most the height it was made for. */
export function inventoryLines(layout: InventoryLayout): number {
  return Number(layout.hints) + layout.rows + (layout.borders ? 2 : 0) + Number(layout.header);
}
