import type { Key } from "ink";
import { UNSAFE, fitStart, printable } from "../../text.js";

/** What a masked field draws for each character: the same mark, never the character. */
const MASK = "*";
/** The cursor, always at the end. */
const CURSOR = "_";

/** Adds typed or pasted text to the search query, dropping control characters and escape-sequence remnants. */
export function appendTyped(query: string, input: string): string {
  return query + input.replace(UNSAFE, "");
}

/** Removes the last character of the query. A character outside the Basic Multilingual Plane counts as one. */
export function deleteLast(query: string): string {
  return Array.from(query).slice(0, -1).join("");
}

/**
 * The text of a one-line field after one key: Backspace and Delete remove the last character, Ctrl and Alt combinations change nothing, and
 * anything else is typed (a paste arrives as one string). The caller handles Enter, Escape, and the keys it gives a meaning first.
 */
export function editTyped(value: string, input: string, key: Pick<Key, "backspace" | "delete" | "ctrl" | "meta">): string {
  if (key.backspace || key.delete) return deleteLast(value);
  if (key.ctrl || key.meta) return value;
  return appendTyped(value, input);
}

/**
 * A field as it is drawn in `width` cells: the text (or one mark per character when `masked`) and the cursor, cut from the start, so the end
 * and the cursor stay visible.
 */
export function fieldText(value: string, masked: boolean, width: number): string {
  const shown = masked ? MASK.repeat(Array.from(value).length) : printable(value);
  return fitStart(`${shown}${CURSOR}`, width);
}
