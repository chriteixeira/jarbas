import { useRef, useState } from "react";

/**
 * A value that the drawing and the key handlers both need: `[value, get, set]`. `value` is state, for rendering (a ref may not be read while
 * rendering). `get` is the latest as the last `set` left it, for key handlers: state changes only after a render, and two keys can arrive
 * before one (`?` then Escape in the same tick), so a handler reads `get()` and never `value`. `set` writes both at once. It takes a value,
 * not an updater, because the handlers need the new value at once.
 */
export function useLatest<T>(initial: T): readonly [value: T, get: () => T, set: (next: T) => void] {
  const [value, setValue] = useState(initial);
  const latest = useRef(initial);
  return [value, () => latest.current, (next) => { latest.current = next; setValue(next); }];
}
