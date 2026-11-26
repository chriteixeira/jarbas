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
 * position counter) on the right: `╭─ Sessions ──── 3/102 ─╮`. When both do not fit, the right-hand
 * text is cut from its start (its end, the counter, stays); when it would keep fewer than 7 cells
 * next to the title the title is dropped for it; then the title alone is cut; then only dashes are
 * left. Always exactly `width` cells (none for a width of 0 or less). Texts must already be printable.
 */
export function borderTop(width: number, title: string, right = ""): BorderTop {
  const titleWidth = cellWidth(title);
  const roomNextToTitle = width - titleWidth - 9;
  const candidates = [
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
