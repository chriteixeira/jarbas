import { Text } from "ink";
import { fitCode } from "./code-spans.js";
import { CODE_COLOR } from "../lib/row.js";

/**
 * A fixed line drawn without the backticks of its code spans, the spans in the code colour, cut to `width` cells of visible text. It is drawn inside
 * the caller's `Text` (which sets the wrapping and the indent), and a line with nothing visible is one space so the row keeps its height.
 */
export function CodeLine({ line, width }: { line: string; width: number }) {
  const segments = fitCode(line, width);
  if (segments.length === 0) return <>{" "}</>;
  return <>{segments.map((segment, index) => (segment.code ? <Text key={index} color={CODE_COLOR}>{segment.text}</Text> : segment.text))}</>;
}
