import { UNSAFE } from "../../../text.js";

/** Adds typed or pasted text to the search query, dropping control characters and escape-sequence remnants. */
export function appendTyped(query: string, input: string): string {
  return query + input.replace(UNSAFE, "");
}

/** Removes the last character of the query. A character outside the Basic Multilingual Plane counts as one. */
export function deleteLast(query: string): string {
  return Array.from(query).slice(0, -1).join("");
}
