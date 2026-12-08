import { wholeLines } from "../../lib/layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { cellWidth, fit } from "../../../text.js";
import { OVERVIEW_TEXTS } from "./agent-texts.js";
import type { OverviewLine } from "./agent-overview.js";

/** What an agent's overview has to show: its number of lines, whether it has the note of a CLI that is not checked, and whether it has the alert line. */
interface AgentSize {
  lines: number;
  note: boolean;
  alert?: boolean;
}

/** What the overview draws at one height and width. */
export interface AgentLayout {
  hints: boolean;
  /** The alert line at the top (the Codex account could not be read). */
  alert: boolean;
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
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hint, the alert (it says that
 * something could not be read), the note (it says what is missing, so it comes before the lines), the first line, the title, the other lines, and last the line that closes the title (the blank under it, or
 * the frame's bottom border: the top border is the title line itself). So the frame is the first thing to go as the height shrinks, and something
 * shown at one height is shown at every greater one. The frame is never drawn below `MIN_FRAMED_WIDTH` columns: the page is then the title, a blank
 * line, and the lines. Every line is cut by the screen, never wrapped.
 */
export function agentLayout(height: number, width: number, size: AgentSize): AgentLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const alert = (size.alert ?? false) && left >= 1;
  left -= Number(alert);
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
  return { hints, alert, note, lines, title, gap: closing && !framed, framed };
}

/** The gap between the label column and the value. */
const LABEL_GAP = "  ";

/** The label column: as wide as the widest label of these lines, so the values line up. */
export function labelWidth(lines: readonly OverviewLine[]): number {
  return lines.reduce((widest, item) => Math.max(widest, cellWidth(item.label)), 0);
}

/** The cells of a usage limit's bar. */
export const BAR_CELLS = 20;
const BAR_FULL = "█";
const BAR_EMPTY = "░";

/** A usage limit's bar: the used part (drawn in the level's colour) and the rest (dim). Together `BAR_CELLS` cells. */
export interface LimitBar {
  used: string;
  rest: string;
}

/** One line as the screen draws it: the label (dim), the bar of a usage limit when it fits, and the value. */
export interface DrawnLine {
  label: string;
  bar?: LimitBar;
  value: string;
}

function limitBar(percent: number): LimitBar {
  const used = Math.min(BAR_CELLS, Math.max(0, Math.round((percent / 100) * BAR_CELLS)));
  return { used: BAR_FULL.repeat(used), rest: BAR_EMPTY.repeat(BAR_CELLS - used) };
}

/**
 * One line of the overview, `width` cells wide at most: the label padded to its column, two spaces, then the value. The value is cut first, then the
 * label; a line is never wrapped. Returned in pieces so the screen can dim the label and colour the bar. A usage limit has its bar and two spaces
 * before the value when all of it fits; with less room the bar goes first, then the reset time (`42% used`), and only then is the rest cut.
 */
export function overviewLine(item: OverviewLine, labels: number, width: number): DrawnLine {
  const room = Math.max(0, wholeLines(width));
  const label = fit(item.label.padEnd(labels) + LABEL_GAP, Math.min(room, labels + LABEL_GAP.length));
  const rest = Math.max(0, room - cellWidth(label));
  if (rest === 0) return { label, value: "" };
  const { limit } = item;
  if (limit === undefined) return { label, value: fit(item.value, rest, false) };
  if (BAR_CELLS + LABEL_GAP.length + cellWidth(item.value) <= rest) return { label, bar: limitBar(limit.percent), value: `${LABEL_GAP}${item.value}` };
  if (cellWidth(item.value) <= rest) return { label, value: item.value };
  return { label, value: fit(OVERVIEW_TEXTS.usage(limit.percent, undefined), rest, false) };
}
