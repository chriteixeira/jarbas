import type { Key } from "ink";
import { barRows, detailsGeometry, detailsMaxScroll } from "../components/description.js";
import type { DetailsGeometry, DetailsItem } from "../components/description.js";
import { useLatest } from "./use-latest.js";

/** Whether the details are open and how far they are scrolled. */
export interface DetailsState {
  open: boolean;
  scroll: number;
}

const CLOSED: DetailsState = { open: false, scroll: 0 };

/** What the details need of the screen: the focused item (none when the screen has nothing to describe), the screen's height, and the rows the screen keeps for itself (see `detailsGeometry`). */
export interface DetailsInput {
  item: DetailsItem | undefined;
  height: number;
  keep: number;
}

/**
 * The state after one key, or `undefined` when the key is not the details' (the screen then handles it). Closed, only `?` is, and only for
 * an item with texts, and it opens at the top. Open, every key is: `?` and Escape close, the arrows and `j` `k` scroll a line, the page keys a page, and the
 * rest change nothing. The scroll stays between the top and the last first-line that still fills the popup.
 */
export function detailsKey(state: DetailsState, input: string, key: Key, at: DetailsInput): DetailsState | undefined {
  if (!state.open) return input === "?" && at.item !== undefined ? { open: true, scroll: 0 } : undefined;
  if (input === "?" || key.escape) return CLOSED;
  const lines = at.item?.texts.details.length ?? 0;
  const geometry = detailsGeometry(at.height, lines, at.keep);
  const scrolled = (delta: number): DetailsState => ({ open: true, scroll: Math.max(0, Math.min(detailsMaxScroll(lines, geometry), state.scroll + delta)) });
  if (key.upArrow || input === "k") return scrolled(-1);
  if (key.downArrow || input === "j") return scrolled(1);
  if (key.pageUp) return scrolled(-geometry.textRows);
  if (key.pageDown) return scrolled(geometry.textRows);
  return state;
}

/** What `useDetails` gives a screen. */
export interface Details {
  /** How the details are shown, or `undefined` while they are closed (or there is nothing to show). The screen draws `DetailsView` for `full`. */
  geometry: DetailsGeometry | undefined;
  scroll: number;
  /** Rows the popup takes off the screen's height, to lay out the rest in what is left. */
  popupRows: number;
  /** Rows the description bar takes (0 while a popup is shown, and for an item with no text). */
  bar: number;
  /** One key, for the screen's key handler after its own guards. True when the details took it, and the screen does nothing more with it. */
  key: (input: string, key: Key) => boolean;
}

/**
 * The details view of a screen, as the focused item and the height give it: whether it is open and how far it is scrolled, where it goes
 * (`geometry`), and the one key function that routes `?`, Escape, and the scroll keys. `now` gives the focused item as the last key left it,
 * for a screen whose focus is a `useLatest` value: a key reads it, never the render `item`.
 */
export function useDetails({ item, height, keep, now }: DetailsInput & { now?: () => DetailsItem | undefined }): Details {
  const [view, get, set] = useLatest(CLOSED);
  const geometry = view.open && item !== undefined ? detailsGeometry(height, item.texts.details.length, keep) : undefined;
  const popupRows = geometry?.mode === "popup" ? geometry.rows : 0;
  return {
    geometry,
    scroll: view.scroll,
    popupRows,
    bar: popupRows > 0 ? 0 : barRows(item?.texts),
    key: (input, key) => {
      const next = detailsKey(get(), input, key, { item: now === undefined ? item : now(), height, keep });
      if (next === undefined) return false;
      set(next);
      return true;
    },
  };
}
