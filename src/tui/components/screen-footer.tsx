import { Text } from "ink";
import { DescriptionBar } from "./description-bar.js";
import { DETAILS_HINTS } from "./description.js";
import type { DetailsItem } from "./description.js";
import { DetailsPopup } from "./details-view.js";
import { HintLine } from "./hint-line.js";
import { fitHints } from "./hints.js";
import type { HintItem } from "./hints.js";
import { INDENT } from "../lib/indent.js";
import { FAILURE_COLOR } from "../lib/row.js";
import type { Details } from "../hooks/use-details.js";
import { StatusLine } from "./status-line.js";

interface ScreenFooterProps {
  /** The screen's details (`useDetails`): the popup is drawn while they are open. */
  details: Pick<Details, "geometry" | "scroll">;
  /** The focused item: the popup's title and texts, and the bar's line. */
  item: DetailsItem | undefined;
  width: number;
  /** The layout's answers: whether the description bar and the hint line fit. */
  bar: boolean;
  hints: boolean;
  /** The screen's key hints, for the hint line while the popup is closed. */
  items: readonly HintItem[];
  /** A failure text: it takes the bar's line, or the hint line when there is no bar and no popup, so a failure is never silent. */
  notice?: string;
  /** What the shell waits for (a save), with the spinner: it takes the bar's line while it runs. Where the layout has no bar it is not drawn: the hint line keeps its row. */
  progress?: string;
}

/**
 * The bottom of a screen with a description bar, drawn under its flexible spacer: the details popup while it is open, or else the description bar
 * (carrying the notice, or the progress with its spinner while the shell waits); then the hint line, which is the popup's own hints while it is open, or the notice in red when there is no bar to
 * carry it, or the screen's hints. The screen keeps its layout, its keys, and its priorities; this is only what they all draw at the bottom.
 */
export function ScreenFooter({ details, item, width, bar, hints, items, notice, progress }: ScreenFooterProps) {
  const popup = details.geometry?.mode === "popup" && item !== undefined ? { item, textRows: details.geometry.textRows } : undefined;
  return (
    <>
      {popup && <DetailsPopup title={popup.item.label} details={popup.item.texts.details} scroll={details.scroll} width={width} textRows={popup.textRows} />}
      {bar && (progress === undefined
        ? <DescriptionBar texts={item?.texts} notice={notice} width={width} />
        : <StatusLine status={{ text: progress, busy: true }} width={width} />)}
      {hints && (popup
        ? <HintLine items={fitHints(DETAILS_HINTS, width)} />
        : notice !== undefined && !bar
          ? <Text color={FAILURE_COLOR} wrap="truncate">{INDENT}{notice}</Text>
          : <HintLine items={fitHints(items, width)} />)}
    </>
  );
}
