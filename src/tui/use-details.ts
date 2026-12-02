import { useRef, useState } from "react";
import type { Key } from "ink";

/**
 * The details view of a screen: whether it is open and how far it is scrolled. State drives the drawing; the refs hold the latest
 * value for the keys, because state changes only after a render and two keys can arrive before one (`?` then Escape in the same tick).
 */
export function useDetails() {
  const [view, setView] = useState({ open: false, scroll: 0 });
  const now = useRef({ open: false, scroll: 0 });

  function set(next: { open: boolean; scroll: number }): void {
    now.current = next;
    setView(next);
  }

  return {
    open: view.open,
    scroll: view.scroll,
    /** True while the view is open, as the last key left it. */
    isOpen: (): boolean => now.current.open,
    show: (): void => { set({ open: true, scroll: 0 }); },
    hide: (): void => { set({ open: false, scroll: 0 }); },
    /**
     * One key while the view is open, for the screen that owns it: `?` and Escape close it, the arrows and `j` `k` scroll a line, the page keys a page
     * (`rows`, the lines it shows), and `max` is the furthest it can scroll. Every other key is ignored.
     */
    key: (input: string, key: Key, rows: number, max: number): void => {
      const scrolled = (delta: number): void => { set({ open: true, scroll: Math.max(0, Math.min(max, now.current.scroll + delta)) }); };
      if (input === "?" || key.escape) set({ open: false, scroll: 0 });
      else if (key.upArrow || input === "k") scrolled(-1);
      else if (key.downArrow || input === "j") scrolled(1);
      else if (key.pageUp) scrolled(-rows);
      else if (key.pageDown) scrolled(rows);
    },
  };
}
