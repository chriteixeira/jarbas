import { Text } from "ink";
import { cellWidth } from "../../text.js";
import { fieldText } from "../lib/typed-text.js";

interface TextFieldProps {
  /** What the user typed so far. */
  value: string;
  /** Drawn before the text, such as `/` for the search or the page's indent. */
  prefix?: string;
  /** One mark per character in place of the text: for a password, which is never drawn. */
  masked?: boolean;
  /** Cells of the whole line, the prefix included. */
  width: number;
}

/**
 * One line a user types into: the prefix, the text (or its mask), and the cursor at the end, cut from the start so the end stays visible. It only
 * draws: the screen that owns the value handles the keys (`editTyped`), so its Enter and Escape mean what the screen says.
 */
export function TextField({ value, prefix = "", masked = false, width }: TextFieldProps) {
  return <Text wrap="truncate">{prefix}{fieldText(value, masked, Math.max(0, width - cellWidth(prefix)))}</Text>;
}
