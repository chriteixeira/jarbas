import { cellWidth, fit, fitStart } from "./text.js";

/**
 * The top line of a rounded box, in pieces so that the caller can dim the line and draw the texts
 * normally: `lead`, `title`, `fill`, `right`, `tail` joined are exactly the requested width.
 */
export interface BorderTop {
  lead: string;
  title: string;
  fill: string;
  right: string;
  tail: string;
}

/** Fewest cells the right-hand text keeps next to the title before the title is given up for it. */
const MIN_RIGHT = 7;

/** Between the title and its detail (the scope of the Sessions box). */
const DETAIL_SEPARATOR = " · ";
/** Fewest cells the detail keeps (the cut mark and three characters) before it is dropped instead of cut further. */
const MIN_DETAIL = 4;
/** Cells of the line that are neither the title nor the right-hand text: the corners, the spaces, and at least one dash. */
const FRAME_CELLS_WITH_RIGHT = 9;
const FRAME_CELLS_WITHOUT_RIGHT = 6;

/** The pieces for one title and one right-hand text, or undefined when they do not fit with at least one dash between. */
function assemble(width: number, title: string, right: string): BorderTop | undefined {
  const lead = title !== "" ? "╭─ " : "╭";
  const afterTitle = title !== "" ? " " : "";
  const beforeRight = right !== "" ? " " : "";
  const tail = right !== "" ? " ─╮" : "╮";
  const dashes = width - lead.length - cellWidth(title) - afterTitle.length - beforeRight.length - cellWidth(right) - tail.length;
  if (dashes < 1) return undefined;
  return { lead, title, fill: `${afterTitle}${"─".repeat(dashes)}${beforeRight}`, right, tail };
}

/** A line of dashes with corners when there is room for them. */
function plain(width: number): BorderTop {
  if (width < 2) return { lead: "", title: "", fill: "─".repeat(Math.max(0, width)), right: "", tail: "" };
  return { lead: "╭", title: "", fill: "─".repeat(width - 2), right: "", tail: "╮" };
}

/**
 * The top border of a box `width` cells wide with `title` on the left and `right` (such as a
 * position counter) on the right: `╭─ Sessions ──── 3/102 ─╮`. A `detail` (the scope of the list)
 * follows the title after a dot: `╭─ Sessions · ~/work ── 3/102 ─╮`. When everything does not fit, the
 * detail is cut first, from its start so the end of a folder path stays; it is dropped when it would
 * keep fewer than 4 cells. Then the right-hand text is cut from its start (its end, the counter,
 * stays); when it would keep fewer than 7 cells next to the title the title is dropped for it; then
 * the title alone is cut; then only dashes are left. Always exactly `width` cells (none for a width
 * of 0 or less). Texts must already be printable.
 */
export function borderTop(width: number, title: string, right = "", detail = ""): BorderTop {
  const titleWidth = cellWidth(title);
  const roomNextToTitle = width - titleWidth - 9;
  const frame = right !== "" ? FRAME_CELLS_WITH_RIGHT : FRAME_CELLS_WITHOUT_RIGHT;
  const roomForDetail = width - frame - titleWidth - cellWidth(DETAIL_SEPARATOR) - cellWidth(right);
  const detailed = title !== "" && detail !== "";
  const candidates = [
    () => (detailed ? assemble(width, `${title}${DETAIL_SEPARATOR}${detail}`, right) : undefined),
    () => (detailed && roomForDetail >= MIN_DETAIL ? assemble(width, `${title}${DETAIL_SEPARATOR}${fitStart(detail, roomForDetail)}`, right) : undefined),
    () => assemble(width, title, right),
    () => (right !== "" && roomNextToTitle >= MIN_RIGHT ? assemble(width, title, fitStart(right, roomNextToTitle)) : undefined),
    () => (right !== "" && width - 6 >= 1 ? assemble(width, "", fitStart(right, width - 6)) : undefined),
    () => (title !== "" && width - 6 >= 1 ? assemble(width, fit(title, width - 6, false), "") : undefined),
  ];
  for (const candidate of candidates) {
    const pieces = candidate();
    if (pieces) return pieces;
  }
  return plain(width);
}

/** The pieces joined, for tests and plain output. */
export function joinBorder(pieces: BorderTop): string {
  return `${pieces.lead}${pieces.title}${pieces.fill}${pieces.right}${pieces.tail}`;
}
