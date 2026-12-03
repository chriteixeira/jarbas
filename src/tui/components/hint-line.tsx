import { Text } from "ink";
import { CYAN } from "../lib/row.js";
import { HINT_SEPARATOR } from "./hints.js";
import { INDENT } from "../lib/indent.js";
import type { HintItem } from "./hints.js";

/** How a key is drawn: bold in the accent colour of the column header. The label and the separator are dim. */
export const HINT_KEY_STYLE = { bold: true, color: CYAN } as const;

/** The key hint line: `items` already fitted to the width. One line, never wrapped. */
export function HintLine({ items }: { items: readonly HintItem[] }) {
  return (
    <Text wrap="truncate">
      {INDENT}
      {items.map((item, index) => (
        <Text key={item.keys}>
          {index > 0 && <Text dimColor>{HINT_SEPARATOR}</Text>}
          <Text bold={HINT_KEY_STYLE.bold} color={HINT_KEY_STYLE.color}>{item.keys}</Text>
          <Text dimColor>{` ${item.label}`}</Text>
        </Text>
      ))}
    </Text>
  );
}
