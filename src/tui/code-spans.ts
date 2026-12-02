import { fit } from "./text.js";

/** One run of a fixed text: plain, or `code` (it was written between backticks, and is drawn in the code colour without them). */
export interface Segment {
  text: string;
  code: boolean;
}

/**
 * Splits a fixed text into plain and code segments. A span written as `like this` is a code segment without its backticks. An unpaired backtick
 * is not a span: it and the rest of the line are plain, and the character is kept. An empty pair (two backticks in a row) shows nothing. Pure.
 */
export function splitCode(line: string): Segment[] {
  const segments: Segment[] = [];
  let rest = line;
  while (rest !== "") {
    const open = rest.indexOf("`");
    if (open === -1) break;
    const close = rest.indexOf("`", open + 1);
    if (close === -1) break;
    if (open > 0) segments.push({ text: rest.slice(0, open), code: false });
    if (close > open + 1) segments.push({ text: rest.slice(open + 1, close), code: true });
    rest = rest.slice(close + 1);
  }
  if (rest !== "") segments.push({ text: rest, code: false });
  return segments;
}

/** What the line looks like on screen, without the backticks of its code spans. Its width is the width the layout counts. */
export function visibleText(line: string): string {
  return splitCode(line).map((segment) => segment.text).join("");
}

/**
 * The segments of `line` cut to at most `width` cells of visible text, ending in "…" when it was cut (the same cut as `fit`), so colour wraps the
 * text that was already cut and the backticks never take a cell.
 */
export function fitCode(line: string, width: number): Segment[] {
  const segments = splitCode(line);
  const visible = segments.map((segment) => segment.text).join("");
  const cut = fit(visible, width, false);
  if (cut === visible) return segments;
  let left = Array.from(cut).length - 1; // The cut text ends in the cut mark.
  const kept: Segment[] = [];
  for (const segment of segments) {
    if (left <= 0) break;
    const chars = Array.from(segment.text);
    kept.push({ text: chars.slice(0, left).join(""), code: segment.code });
    left -= chars.length;
  }
  return cut === "" ? [] : [...kept.filter((segment) => segment.text !== ""), { text: "…", code: false }];
}
