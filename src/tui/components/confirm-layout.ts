import { wholeLines } from "../lib/layout.js";

/** Columns the card may take at most. */
export const MAX_CARD_WIDTH = 72;
/** Below this width the card has no border and its lines are cut to the width: the border would leave no room for the text. */
export const MIN_FRAMED_WIDTH = 40;
/** Columns kept clear of the card: the indent at its left and one at its right. */
export const CARD_MARGIN = 2;

/** What a confirm dialog has to show: the number of explanation lines, and whether there is a failure notice. */
interface DialogSize {
  explanation: number;
  notice: boolean;
}

/** What the confirm dialog draws at one size, top to bottom: the page title, the card (heading, explanation, question, options, notice), and the hint line. */
export interface ConfirmLayout {
  hints: boolean;
  question: boolean;
  options: boolean;
  /** The failure notice, under the options. */
  notice: boolean;
  heading: boolean;
  /** The page's title line. */
  title: boolean;
  /** How many explanation lines show, from the top. */
  explanation: number;
  /** The card's border (two lines). Never drawn below `MIN_FRAMED_WIDTH` columns. */
  framed: boolean;
  /** The blank line between the question and the options. */
  optionsGap: boolean;
  /** The blank line between the explanation and the question. */
  explanationGap: boolean;
  /** The blank line between the heading and the explanation. */
  headingGap: boolean;
  /** The blank line between the page title and the card. */
  titleGap: boolean;
  /** Outer columns of the card: at most `MAX_CARD_WIDTH`, and the terminal's width less its margins; the whole width when it has no border. */
  cardWidth: number;
}

/**
 * What fits in `height` lines at `width` columns. As the height grows the parts are added in this order: the key hints, the question, the
 * options, the failure notice (a failure is never silent), the heading, the page title, the explanation lines (one at a time, the first line
 * first), the border (two lines, only once every explanation line shows), then the blank lines: between question and options, between the
 * explanation and the question, under the heading, and under the page title. So as the height shrinks the blank lines go first, then the
 * border, the explanation, the page title, and the heading, and the question and the options stay longest after the hint line. Something shown
 * at one height is shown at every greater one (at every width). The border also needs `MIN_FRAMED_WIDTH` columns; below that its two lines go to the blank lines.
 */
export function confirmLayout(height: number, width: number, size: DialogSize): ConfirmLayout {
  let left = wholeLines(height);
  const take = (cost = 1): boolean => {
    if (left < cost) return false;
    left -= cost;
    return true;
  };
  const hints = take();
  const question = take();
  const options = take();
  const notice = size.notice && take();
  const heading = take();
  const title = take();
  let explanation = 0;
  while (explanation < size.explanation && take()) explanation += 1;
  const roomForBorder = wholeLines(width) >= MIN_FRAMED_WIDTH;
  const complete = explanation === size.explanation;
  const framed = roomForBorder && complete && take(2);
  // The blank lines come only once the card is settled: with its border, or when it never has one.
  const settled = complete && (framed || !roomForBorder);
  const gap = (): boolean => settled && take();
  const optionsGap = gap();
  const explanationGap = gap();
  const headingGap = gap();
  const titleGap = gap();
  const cardWidth = framed ? Math.min(MAX_CARD_WIDTH, Math.max(0, wholeLines(width) - CARD_MARGIN)) : wholeLines(width);
  return { hints, question, options, notice, heading, title, explanation, framed, optionsGap, explanationGap, headingGap, titleGap, cardWidth };
}
