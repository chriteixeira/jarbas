import { wholeLines } from "../lib/layout.js";

/** What the turn-on prompt draws at one height, top to bottom: the title, a blank line, the text lines, the notice, and the key hints. */
export interface PromptLayout {
  hints: boolean;
  title: boolean;
  /** The blank line under the title. */
  gap: boolean;
  /** How many of the text lines show, from the top. */
  lines: number;
  /** The failure notice, under the text lines. */
  notice: boolean;
}

/**
 * What fits in `height` lines. As the height grows the parts are added in this order: the key hints, the first text line, the notice (a failure
 * is never silent, so it comes before the title), the title, the other text lines, and the blank line under the title. Something shown at one
 * height is shown at every greater one, and the hint line is always the last line.
 */
export function promptLayout(height: number, lineCount: number, hasNotice: boolean): PromptLayout {
  let left = wholeLines(height);
  const hints = left >= 1;
  left -= Number(hints);
  const first = lineCount > 0 && left >= 1;
  left -= Number(first);
  const notice = hasNotice && left >= 1;
  left -= Number(notice);
  const title = first && left >= 1;
  left -= Number(title);
  const more = title ? Math.min(lineCount - 1, left) : 0;
  left -= more;
  const gap = title && more === lineCount - 1 && left >= 1;
  return { hints, title, gap, lines: Number(first) + more, notice };
}
