import { Text } from "ink";
import { ACCENT_COLOR } from "./accent.js";
import { INDENT } from "../lib/indent.js";
import { FAILURE_COLOR } from "../lib/row.js";
import { useSpinner } from "../hooks/use-spinner.js";
import { cellWidth, fit } from "../../text.js";

interface StatusLineProps {
  /** What to say: `busy` while something runs (a spinner before it, the text dim), else a failure (in red, no spinner). Left out draws a blank line. */
  status?: { text: string; busy: boolean };
  width: number;
}

/**
 * One status line, cut to the width and never wrapped: the spinner and the text while something runs, a failure in red, or a blank line, so the
 * line stays in its place. The spinner ticks inside this component only, so a tick redraws this line and not the screen around it.
 */
export function StatusLine({ status, width }: StatusLineProps) {
  const busy = status?.busy ?? false;
  const frame = useSpinner(busy);
  const room = Math.max(0, width - cellWidth(INDENT));
  if (status === undefined) return <Text> </Text>;
  if (!busy) return <Text color={FAILURE_COLOR} wrap="truncate">{INDENT}{fit(status.text, room, false)}</Text>;
  const glyph = fit(`${frame} `, room, false);
  return (
    <Text wrap="truncate">
      {INDENT}<Text color={ACCENT_COLOR}>{glyph}</Text><Text dimColor>{fit(status.text, Math.max(0, room - cellWidth(glyph)), false)}</Text>
    </Text>
  );
}
