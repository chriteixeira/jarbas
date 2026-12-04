import { Text } from "ink";
import { INDENT } from "../lib/indent.js";
import { CARD_COLOR } from "./card.js";

/** One choice of a row of options. */
export interface OptionItem {
  /** What the owner of the keys gets back when this option is chosen. */
  id: string;
  label: string;
}

/** The mark of the selected option, so the selection reads without colour. */
export const OPTION_MARK = "❯";
/** Spaces between two options, not counting the two columns every option keeps for its mark. */
const OPTION_GAP = "    ";

interface OptionsProps {
  options: readonly OptionItem[];
  /** The index of the selected option. */
  selected: number;
  /** The colour of the selected option, which is drawn inverse in it. */
  color?: string;
}

/**
 * A row of options on one line, one column in: each has two columns for its mark, so the labels stay where they are as the selection moves. The selected
 * one is `❯ label`, inverse in `color`; the others are dim. Presentational only: the keys belong to whoever draws it. The line is cut to the width, never wrapped.
 */
export function Options({ options, selected, color = CARD_COLOR }: OptionsProps) {
  return (
    <Text wrap="truncate">
      {INDENT}
      {options.map((option, index) => (
        <Text key={option.id}>
          {index > 0 && OPTION_GAP}
          {index === selected
            ? <Text color={color} inverse>{`${OPTION_MARK} ${option.label}`}</Text>
            : <Text dimColor>{`  ${option.label}`}</Text>}
        </Text>
      ))}
    </Text>
  );
}
