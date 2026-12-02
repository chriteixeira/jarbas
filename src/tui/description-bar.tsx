import { Text } from "ink";
import type { ItemTexts } from "./description.js";
import { HINT_INDENT } from "./hints.js";
import { FAILURE_COLOR } from "./row.js";
import { CodeLine } from "./code-line.js";
import { fit } from "./text.js";

/**
 * The description bar, shared by the screens: a dim divider, the one short line of the focused item, and a dim divider, drawn above the hint line
 * (`BAR_ROWS` lines in all, dropped together). A screen with nothing to describe does not draw it and loses no row. The dividers keep the
 * one-column indent on both sides, and the line is cut and never wrapped. `notice` (a failure, in red) takes the place of the short line.
 */
export function DescriptionBar({ texts, notice, width }: { texts: ItemTexts | undefined; notice?: string; width: number }) {
  const divider = `${HINT_INDENT}${"─".repeat(Math.max(0, width - 2 * HINT_INDENT.length))}`;
  const line = notice ?? texts?.short ?? "";
  return (
    <>
      <Text dimColor wrap="truncate">{divider}</Text>
      <Text wrap="truncate" color={notice === undefined ? undefined : FAILURE_COLOR}>{HINT_INDENT}{notice === undefined ? <CodeLine line={line} width={Math.max(0, width - HINT_INDENT.length)} /> : fit(line, Math.max(0, width - HINT_INDENT.length), false)}</Text>
      <Text dimColor wrap="truncate">{divider}</Text>
    </>
  );
}
