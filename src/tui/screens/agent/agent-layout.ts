import { wholeLines } from "../../lib/layout.js";
import { MIN_FRAMED_WIDTH } from "../../components/confirm-layout.js";
import { cellWidth, fit } from "../../../text.js";
import { OVERVIEW_TEXTS } from "./agent-texts.js";
import type { OverviewLine } from "./agent-overview.js";

/** What an agent's overview has to show: the lines of each section in order (the CLI's own first), and whether it has the note of a CLI that is not checked. */
interface AgentSize {
  sections: readonly number[];
  note: boolean;
}

/**
 * How the sections are drawn: `each` in its own green panel, `one` in a single panel titled with the CLI's name with a blank line between the
 * sections, or `none`, unframed (the title line, a blank line, and the lines).
 */
export type AgentFrames = "each" | "one" | "none";

/** What the overview draws at one height and width. */
export interface AgentLayout {
  hints: boolean;
  /** The status line above the hints. Reserved even when nothing runs, so the page does not jump when it empties. */
  status: boolean;
  /** The note under the lines (a CLI not checked in Settings). */
  note: boolean;
  /** The lines that fit, from the first, counted across the sections. */
  lines: number;
  /** The title: in the top border when framed, else a line of its own. */
  title: boolean;
  /** The blank line under the title line, when there is no frame. */
  gap: boolean;
  /** A blank line between two sections (`one`, or `none` when the height has room for them). */
  breaks: boolean;
  frames: AgentFrames;
}

/**
 * What fits in `height` lines and `width` columns. As the height grows the parts are added in this order: the key hint, the status line (it carries
 * a failure, so it comes next), the note (it says what is missing, so it comes before the lines), the first line, the title, the other lines (the
 * later sections are cut first), the line that closes the title (the blank under it, or the bottom border: the top border is the title line itself),
 * the blank lines between the sections (which makes the single frame), and last the borders that give each section its own panel. So the panels
 * are the first thing to go as the height shrinks, then the single frame, and something shown at one height is shown at every greater one. No
 * frame is drawn below `MIN_FRAMED_WIDTH` columns. With one section, the single frame and the panels are the same. Every line is cut by the screen,
 * never wrapped.
 */
export function agentLayout(height: number, width: number, size: AgentSize): AgentLayout {
  let left = wholeLines(height);
  const take = (wanted: boolean, cost = 1): boolean => {
    const fits = wanted && left >= cost;
    if (fits) left -= cost;
    return fits;
  };
  const hints = take(true);
  const status = take(true);
  const note = take(size.note);
  const counts = size.sections.map(wholeLines);
  const want = counts.reduce((sum, count) => sum + count, 0);
  const first = take(want > 0);
  const title = take(first || want === 0);
  const more = title ? Math.min(want - Number(first), left) : 0;
  left -= more;
  const lines = Number(first) + more;
  const closing = take(title && lines === want);
  const between = Math.max(0, counts.filter((count) => count > 0).length - 1);
  const spaced = take(closing && want > 0, between);
  const framed = spaced && wholeLines(width) >= MIN_FRAMED_WIDTH;
  const each = framed && take(true, between);
  const frames: AgentFrames = each ? "each" : framed ? "one" : "none";
  return { hints, status, note, lines, title, gap: closing && frames === "none", breaks: spaced && between > 0 && !each, frames };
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
  if (item.label === "") return { label: "", value: fit(item.value, room, false) }; // A line with no label starts at the left.
  const label =fit(item.label.padEnd(labels) + LABEL_GAP, Math.min(room, labels + LABEL_GAP.length));
  const rest = Math.max(0, room - cellWidth(label));
  if (rest === 0) return { label, value: "" };
  const { limit } = item;
  if (limit === undefined) return { label, value: fit(item.value, rest, false) };
  if (BAR_CELLS + LABEL_GAP.length + cellWidth(item.value) <= rest) return { label, bar: limitBar(limit.percent), value: `${LABEL_GAP}${item.value}` };
  if (cellWidth(item.value) <= rest) return { label, value: item.value };
  return { label, value: fit(OVERVIEW_TEXTS.usage(limit.percent, undefined), rest, false) };
}
