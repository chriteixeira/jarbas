import { wholeLines } from "./layout.js";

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

/** What the MCP block has to show: its number of lines, and whether they are a table (a column header is then worth a line). */
export interface McpSize {
  lines: number;
  table: boolean;
}

/** What the MCP block draws under the CLI block. `lines` is the number of content lines, the `+N more` line included. */
export interface McpLayout {
  /** The block is drawn at all: its frame (title and bottom border), its column header when `header`, and at least one line. */
  shown: boolean;
  header: boolean;
  lines: number;
  /** The number of lines that were cut, which the last line says as `+N more`. 0 when every line fits. */
  more: number;
}

const HIDDEN: McpLayout = { shown: false, header: false, lines: 0, more: 0 };
/** The MCP block's frame: its titled top line and its bottom border. */
const MCP_FRAME_LINES = 2;

/**
 * What fits of the MCP block in `height` lines. The CLI block has priority: the MCP block gets only what is left after the key
 * hints and the whole CLI block (its rows, frame, and column header), so it is shown from the height at which it can have its
 * frame, its column header (a table only), and one line. When its lines do not fit, the last line that fits becomes `+N more`, with N
 * counting every line that is not drawn. Something hidden at one height is hidden at every smaller one.
 */
export function mcpLayout(height: number, size: McpSize, rowCount = INVENTORY_ROWS): McpLayout {
  const cli = inventoryLayout(height, rowCount);
  if (!cli.header || size.lines < 1) return HIDDEN;
  const header = size.table;
  const content = wholeLines(height) - (1 + cli.rows + MCP_FRAME_LINES + 1) - MCP_FRAME_LINES - Number(header);
  if (content < 1) return HIDDEN;
  if (size.lines <= content) return { shown: true, header, lines: size.lines, more: 0 };
  return { shown: true, header, lines: content, more: size.lines - (content - 1) };
}
