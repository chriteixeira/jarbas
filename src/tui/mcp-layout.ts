import { wholeLines } from "./layout.js";

/** What the MCP servers area has to show: its number of lines, and whether they are a table (a column header is then worth a line). */
export interface McpSize {
  lines: number;
  table: boolean;
}

/** What the MCP servers area draws at one height, top to bottom. `lines` is the number of content lines, the `+N more` line included. */
export interface McpLayout {
  hints: boolean;
  /** The frame: its titled top line and its bottom border. */
  framed: boolean;
  /** The column header, inside the frame (a table only). */
  header: boolean;
  lines: number;
  /** The number of lines that were cut, which the last line says as `+N more`. 0 when every line fits. */
  more: number;
}

/** Content lines (or all of them, when there are fewer) that the frame is worth: it is drawn only when it leaves this many. */
const MIN_FRAMED_LINES = 3;

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints, the lines (one each), the frame
 * (two lines, once it leaves `MIN_FRAMED_LINES` lines of content or all of them), and the column header. When the lines do not fit
 * the last line that fits becomes `+N more`, with N counting every line that is not drawn.
 */
export function mcpLayout(height: number, size: McpSize): McpLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const want = wholeLines(size.lines);
  const framed = left - 2 >= Math.min(want, MIN_FRAMED_LINES) && left - 2 >= 1;
  left -= framed ? 2 : 0;
  const header = size.table && framed && left >= 2;
  left -= Number(header);
  const lines = Math.min(want, left);
  const more = want > left && left >= 1 ? want - (left - 1) : 0;
  return { hints, framed, header, lines, more };
}
