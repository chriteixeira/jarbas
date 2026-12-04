import { Text } from "ink";
import { OPTION_MARK } from "./options.js";
import { ACCENT_COLOR } from "./accent.js";

/** Columns the mark of a row takes: the mark and one space, or two spaces, so the cells after it stay where they are as the selection moves. */
export const ROW_MARK_WIDTH = 2;

/**
 * The first two columns of a list row: `❯ ` for the selected row (the mark in the Jarbas green, so the selection also reads without colour) and two
 * spaces for the others. It goes inside the row's own `Text`, which draws the selected row inverse; the mark takes the accent colour inside it.
 */
export function RowMark({ selected }: { selected: boolean }) {
  return selected ? <><Text color={ACCENT_COLOR}>{OPTION_MARK}</Text>{" "}</> : <>{"  "}</>;
}
