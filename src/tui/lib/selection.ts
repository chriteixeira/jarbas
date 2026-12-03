/**
 * Returns the new selected row after moving `delta` rows (+1 is down, -1 is up, a page is the list height).
 * The result stays inside the list: never below 0, never above `count - 1`, and 0 for an empty list.
 */
export function moveSelection(index: number, delta: number, count: number): number {
  return Math.max(Math.min(index + delta, count - 1), 0);
}

/** The selected row, remembered by catalog ID so that it follows its session when the rows change. */
export interface Selection {
  /** Catalog ID of the selected session. Undefined means "whatever row is at `index`". */
  id?: string;
  /** Row the selection was on when it was made, used when the session is no longer shown. */
  index: number;
}

/**
 * The row to highlight in `ids`: the row of the remembered session when it is still shown, otherwise
 * the remembered row clamped to the list. Pure, so it runs on every render without storing anything.
 */
export function resolveSelection(selection: Selection, ids: string[]): number {
  const found = selection.id === undefined ? -1 : ids.indexOf(selection.id);
  return found >= 0 ? found : moveSelection(selection.index, 0, ids.length);
}
