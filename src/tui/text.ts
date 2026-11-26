/** Terminal controls, invisible formatting, and line separators: the characters the catalog schema refuses. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * Replaces every character that could steer the terminal with U+FFFD. The catalog schema already
 * refuses these characters in titles, branches, and paths, so this is a second line of defence for
 * anything drawn on screen.
 */
export function printable(value: string): string {
  return value.replace(UNSAFE, "�");
}

/** Adds typed or pasted text to the search query, dropping control characters and escape-sequence remnants. */
export function appendTyped(query: string, input: string): string {
  return query + input.replace(UNSAFE, "");
}

/** Removes the last character of the query. A character outside the Basic Multilingual Plane counts as one. */
export function deleteLast(query: string): string {
  return Array.from(query).slice(0, -1).join("");
}

/** Characters that take two terminal cells: East Asian wide and fullwidth forms, and emoji. */
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]/u;
/** Combining marks take no cell of their own. */
const COMBINING = /\p{M}/u;

function charWidth(char: string): number {
  if (COMBINING.test(char)) return 0;
  return WIDE.test(char) ? 2 : 1;
}

/** Terminal cells that `text` takes. Wide characters count two, combining marks none. */
export function cellWidth(text: string): number {
  let width = 0;
  for (const char of text) width += charWidth(char);
  return width;
}

/**
 * Cuts `text` to at most `width` cells, ending in "…" when it was cut. With `pad` it is then
 * filled with spaces to exactly `width` cells, so that columns line up.
 */
export function fit(text: string, width: number, pad = true): string {
  if (width <= 0) return "";
  let result = text;
  if (cellWidth(text) > width) {
    result = "";
    let used = 0;
    for (const char of text) {
      const next = charWidth(char);
      if (used + next > width - 1) break;
      result += char;
      used += next;
    }
    result += "…";
  }
  return pad ? result + " ".repeat(Math.max(0, width - cellWidth(result))) : result;
}

/**
 * Cuts `text` from the start to at most `width` cells, beginning with "…" when it was cut, so the
 * end stays visible (the last folder names of a path, the position counter). Never padded.
 */
export function fitStart(text: string, width: number): string {
  if (width <= 0) return "";
  if (cellWidth(text) <= width) return text;
  const chars = Array.from(text);
  let result = "";
  let used = 0;
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const char = chars[index] ?? "";
    const next = charWidth(char);
    if (used + next > width - 1) break;
    result = char + result;
    used += next;
  }
  return `…${result}`;
}
