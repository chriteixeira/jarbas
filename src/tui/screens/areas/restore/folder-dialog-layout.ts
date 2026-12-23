import { wholeLines } from "../../../lib/layout.js";
import { CARD_MARGIN, MAX_CARD_WIDTH, MIN_FRAMED_WIDTH } from "../../../components/confirm-layout.js";

/** What the folder dialog has to show: its lines (the choices, the last of which may be the typed folder), and whether there is a refusal. */
interface FolderDialogSize {
  rows: number;
  notice: boolean;
}

/** What the folder dialog draws at one size, top to bottom: the page title, the card (the folder, the line that says what to pick, the lines, the refusal), and the hints. */
export interface FolderDialogLayout {
  hints: boolean;
  title: boolean;
  /** The blank line between the page title and the card. */
  titleGap: boolean;
  /** The project's original folder, bold at the top of the card. */
  heading: boolean;
  /** The blank line under it. */
  headingGap: boolean;
  /** The line that says what the lines are for. */
  intro: boolean;
  /** How many lines show, in a window that follows the selection. */
  rows: number;
  notice: boolean;
  /** The card's border (two lines). Never drawn below `MIN_FRAMED_WIDTH` columns. */
  framed: boolean;
  cardWidth: number;
}

/** Lines kept before the border comes, so a line never disappears when the height grows and the border arrives. */
const MIN_ROWS_BEFORE_BORDER = 3;

/**
 * What fits in `height` lines at `width` columns. As the height grows the parts are added in this order: the hints, the first line (the selected one
 * stays in the window), the refusal (it is never silent), the folder, the page title, the line that says what to pick, two more lines (three in all,
 * or fewer when there are not so many), the border (two lines), the blank line under the folder, the one under the page title, and then the rest of
 * the lines. Something shown at one height is shown at every greater one. Below `MIN_FRAMED_WIDTH` columns there is never a border.
 */
export function folderDialogLayout(height: number, width: number, size: FolderDialogSize): FolderDialogLayout {
  let left = wholeLines(height);
  const take = (cost = 1): boolean => {
    if (left < cost) return false;
    left -= cost;
    return true;
  };
  const want = wholeLines(size.rows);
  const hints = take();
  const first = want > 0 && take();
  const notice = size.notice && take();
  const heading = take();
  const title = take();
  const intro = take();
  let rows = Number(first);
  const base = Math.min(want, MIN_ROWS_BEFORE_BORDER);
  while (first && rows < base && take()) rows += 1;
  const roomForBorder = wholeLines(width) >= MIN_FRAMED_WIDTH;
  const complete = intro && rows >= base;
  const framed = roomForBorder && complete && take(2);
  const settled = complete && (framed || !roomForBorder);
  const headingGap = settled && take();
  const titleGap = settled && take();
  while (settled && rows < want && take()) rows += 1;
  const cardWidth = framed ? Math.min(MAX_CARD_WIDTH, Math.max(0, wholeLines(width) - CARD_MARGIN)) : wholeLines(width);
  return { hints, title, titleGap, heading, headingGap, intro, rows, notice, framed, cardWidth };
}
