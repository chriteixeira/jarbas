import { Text } from "ink";
import type { ItemTexts } from "./description.js";
import { INDENT } from "../lib/indent.js";
import { FAILURE_COLOR } from "../lib/row.js";
import { CodeLine } from "./code-line.js";
import { fit } from "../../text.js";

interface DescriptionBarProps {
  texts: ItemTexts | undefined;
  /** A failure text: it takes the place of the short line, in red and not dim. */
  notice?: string;
  width: number;
}

/**
 * The description bar, shared by the screens: the one short line of the focused item, dim, drawn directly above the hint line (`BAR_ROWS` line). The
 * blank line above it is the screen's own flexible spacer: it is there whenever the height leaves a line over, and never takes a row from the content.
 * A screen with nothing to describe does not draw it and loses no row. The line keeps the one-column indent, and is
 * cut and never wrapped. `notice` (a failure, in red) takes the place of the short line.
 */
export function DescriptionBar({ texts, notice, width }: DescriptionBarProps) {
  const line = notice ?? texts?.short ?? "";
  const room = Math.max(0, width - INDENT.length);
  return (
    <>
      {notice === undefined
        ? <Text dimColor wrap="truncate">{INDENT}<CodeLine line={line} width={room} /></Text>
        : <Text color={FAILURE_COLOR} wrap="truncate">{INDENT}{fit(line, room, false)}</Text>}
    </>
  );
}
