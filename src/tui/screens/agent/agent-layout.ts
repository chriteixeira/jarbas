import { wholeLines } from "../../lib/layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { cellWidth, fit } from "../../../text.js";
import type { OverviewLine } from "./agent-overview.js";

/** What an agent's overview has to show: its number of lines, and whether it has the note of a CLI that is not checked. */
interface AgentSize {
  lines: number;
  note: boolean;
}

/** What the overview draws at one height and width. */
export interface AgentLayout {
  hints: boolean;
  /** The note under the lines (a CLI not checked in Settings). */
  note: boolean;
  /** The lines that fit, from the first. */
  lines: number;
  /** The title: in the top border when `framed`, else a line of its own. */
  title: boolean;
  /** The blank line under the title line, when there is no frame. */
  gap: boolean;
  /** The green frame around the lines, the title in its top border: it costs what the title line and the blank under it cost. */
  framed: boolean;
}

/**
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hint, the note (it says what is
 * missing, so it comes before the lines), the first line, the title, the other lines, and last the line that closes the title (the blank under it, or
 * the frame's bottom border: the top border is the title line itself). So the frame is the first thing to go as the height shrinks, and something
 * shown at one height is shown at every greater one. The frame is never drawn below `MIN_FRAMED_WIDTH` columns: the page is then the title, a blank
 * line, and the lines. Every line is cut by the screen, never wrapped.
 */
export function agentLayout(height: number, width: number, size: AgentSize): AgentLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const note = size.note && left >= 1;
  left -= Number(note);
  const want = wholeLines(size.lines);
  const first = want > 0 && left >= 1;
  left -= Number(first);
  const title = (first || want === 0) && left >= 1;
  left -= Number(title);
  const more = title ? Math.min(want - Number(first), left) : 0;
  left -= more;
  const lines = Number(first) + more;
  const closing = title && lines === want && left >= 1;
  const framed = closing && want > 0 && wholeLines(width) >= MIN_FRAMED_WIDTH;
  return { hints, note, lines, title, gap: closing && !framed, framed };
}

/** The gap between the label column and the value. */
const LABEL_GAP = "  ";

/** The label column: as wide as the widest label of these lines, so the values line up. */
export function labelWidth(lines: readonly OverviewLine[]): number {
  return lines.reduce((widest, item) => Math.max(widest, cellWidth(item.label)), 0);
}

/**
 * One line of the overview, `width` cells wide at most: the label padded to its column, two spaces, then the value. The value is cut first, then the
 * label; a line is never wrapped. Returned in two pieces so the screen can dim the label.
 */
export function overviewLine(item: OverviewLine, labels: number, width: number): { label: string; value: string } {
  const room = Math.max(0, wholeLines(width));
  const label = fit(item.label.padEnd(labels) + LABEL_GAP, Math.min(room, labels + LABEL_GAP.length));
  const rest = Math.max(0, room - cellWidth(label));
  return { label, value: rest === 0 ? "" : fit(item.value, rest, false) };
}
