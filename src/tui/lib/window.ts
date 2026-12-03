/**
 * First row of the visible window over a list of `count` rows, `height` rows tall, given the previous
 * first row `top` and the selected row. The window moves only when the selection leaves it, and it
 * never leaves empty space at the bottom when the list has enough rows to fill it.
 * Returns 0 when nothing can be shown (`height` or `count` is 0 or less).
 */
export function scrollTop(top: number, selected: number, height: number, count: number): number {
  if (height <= 0 || count <= 0) return 0;
  const row = Math.max(0, Math.min(selected, count - 1));
  let next = top;
  if (row < next) next = row;
  else if (row >= next + height) next = row - height + 1;
  return Math.max(0, Math.min(next, count - height));
}
