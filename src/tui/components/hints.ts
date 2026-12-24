import { cellWidth } from "../../text.js";
import { INDENT } from "../lib/indent.js";

/**
 * One key hint: the key as the user presses it, and what it does. `shortKeys` is the form used when the
 * long one does not fit the width: the same label with fewer keys.
 */
export interface HintItem {
  keys: string;
  shortKeys?: string;
  label: string;
}

/** What decides the hints of the list: whether the shell is busy, whether the "Open in" menu is open, the search mode, a kept search (Escape then clears it, otherwise Escape goes back to Home), the archived toggle, and whether the list shows a folder (`s` then goes to the whole machine) or the whole machine. */
export interface HintState {
  active: boolean;
  menu: boolean;
  searching: boolean;
  query: string;
  showArchived: boolean;
  /** True while the list is scoped to a folder, false while it shows the whole machine. */
  scoped: boolean;
  /** True while the list shows a row to select: `enter` and `o` then have a session to open, else they do nothing and are not listed. */
  selectable: boolean;
  /** True while a refresh runs (the running read): `r` then does nothing and is not listed. Absent reads as false. */
  refreshing?: boolean;
  /** True while the shell is busy with work that Escape cancels (the decision on a running session): Escape is then the one key listed. Absent reads as false. */
  cancel?: boolean;
}

/** Between two hints: a dim middle dot with a space each side. */
export const HINT_SEPARATOR = " · ";

/**
 * The keys in the order they are dropped when the line is too narrow: the first is the first to go,
 * the last (`q`, and `ctrl+c` while busy) the last. The movement hint is shortened first, then `r`,
 * `s`, and `a` go, and only then the movement hint (so movement stays visible at 80 columns), then
 * `←→` (choose, in a confirm dialog), `?` (details, on Home and Setup), `f` (find folders, in Restore), `tab` (complete a folder, in Restore), `e` (another folder, in Restore), `o`, `esc` (`esc home` or `esc clear`, so the way back to Home stays visible), `/`, `space` (Setup), and `enter`. In the menu `1-9` goes before its movement hint. An item is ranked by
 * its short keys when it has them, because it is dropped only after it has been shortened (`↑↓ jk` in
 * the list and the menu, `↑↓` while searching). A key that is not listed is never dropped before a listed one.
 */
export const HINT_DROP_ORDER: readonly string[] = ["r", "s", "a", "1-9", "↑↓ jk", "↑↓", "←→", "?", "f", "tab", "e", "o", "esc", "/", "space", "enter", "q", "ctrl+c"];

const MOVE_LIST: HintItem = { keys: "↑↓ jk pgup pgdn g/G", shortKeys: "↑↓ jk", label: "move" };
/** While searching letters are text, so only the arrows and the page keys move the selection. */
const MOVE_SEARCH: HintItem = { keys: "↑↓ pgup pgdn", shortKeys: "↑↓", label: "move" };

/** The menu's own keys. `q` and `o` close it as well, but only Escape is listed: it is the one that means close everywhere. */
const MENU_HINTS: readonly HintItem[] = [
  { keys: "enter", label: "open" },
  { keys: "1-9", label: "pick" },
  { keys: "esc", label: "close" },
  { keys: "↑↓ jk", label: "move" },
];

/** The hints while the shell is busy: only the keys that work then. Escape when it cancels the work, else Ctrl+C, which quits from anywhere. */
export function busyHintItems(cancel: boolean): HintItem[] {
  return [cancel ? { keys: "esc", label: "cancel" } : { keys: "ctrl+c", label: "quit" }];
}

/** The hints that apply in the current mode. */
export function hintItems({ active, menu, searching, query, showArchived, scoped, selectable, refreshing = false, cancel = false }: HintState): HintItem[] {
  if (!active) return busyHintItems(cancel);
  if (menu) return [...MENU_HINTS];
  if (searching) {
    return [
      { keys: "enter", label: "keep" },
      { keys: "esc", label: "clear" },
      MOVE_SEARCH,
    ];
  }
  return [
    ...(selectable ? [{ keys: "enter", label: "open" }, { keys: "o", label: "open in" }] : []),
    { keys: "/", label: "search" },
    { keys: "esc", label: query !== "" ? "clear" : "home" },
    { keys: "a", label: showArchived ? "hide archived" : "archived" },
    { keys: "s", label: scoped ? "global" : "scoped" },
    ...(refreshing ? [] : [{ keys: "r", label: "sync" }]),
    MOVE_LIST,
  ];
}

/**
 * The hints of Home. While the shell is busy (a sync runs) only `ctrl+c quit` works, as in the list. While a refresh runs (`refreshing`, the running
 * read) `r` does nothing and is not listed, as in the list. The digits are not listed: the area lines show their numbers.
 */
export function homeHintItems(active: boolean, refreshing = false): HintItem[] {
  if (!active) return busyHintItems(false);
  return [
    { keys: "enter", label: "open" },
    ...(refreshing ? [] : [{ keys: "r", label: "sync" }]),
    { keys: "?", label: "details" },
    { keys: "↑↓ jk", label: "move" },
    { keys: "q", label: "quit" },
  ];
}

/**
 * The hints of the Setup screen. On the first start there is nowhere to go back to, so Escape is not listed and `q` quits without saving.
 * From Home (`first` false) Escape goes back without saving, and `q` does nothing, so it is not listed. On a row that opens a page (`opens`, Settings
 * only) Enter opens it and Space does nothing, so only Enter, `?`, the moves, and Escape are listed. While the shell is busy (the save runs) only
 * `ctrl+c quit` works.
 */
export function setupHintItems(active: boolean, first: boolean, opens = false): HintItem[] {
  if (!active) return busyHintItems(false);
  if (opens) return [{ keys: "enter", label: "open" }, { keys: "?", label: "details" }, { keys: "↑↓ jk", label: "move" }, { keys: "esc", label: "back" }];
  return [
    { keys: "space", label: "toggle" },
    { keys: "?", label: "details" },
    { keys: "enter", label: "save" },
    { keys: "↑↓ jk", label: "move" },
    ...(first ? [{ keys: "q", label: "quit" }] : [{ keys: "esc", label: "back" }]),
  ];
}

function dropRank(item: HintItem): number {
  const index = HINT_DROP_ORDER.indexOf(item.shortKeys ?? item.keys);
  return index === -1 ? HINT_DROP_ORDER.length : index;
}

/** The plain text of the line: the indent, then `keys label` items joined by the separator. */
export function hintText(items: readonly HintItem[]): string {
  return INDENT + items.map((item) => `${item.keys} ${item.label}`).join(HINT_SEPARATOR);
}

function shortForm(item: HintItem): HintItem {
  return item.shortKeys === undefined ? item : { keys: item.shortKeys, label: item.label };
}

/**
 * The items that fit in `width` cells, in their original order. The long forms are used when the whole
 * line fits. If not, every item takes its short form. Only then are items dropped one at a time, lowest
 * priority first (see HINT_DROP_ORDER), until the line fits, so an item is never cut in the middle.
 * With no room for even one item the result is empty.
 */
export function fitHints(items: readonly HintItem[], width: number): HintItem[] {
  if (cellWidth(hintText(items)) <= width) return [...items];
  const kept = items.map(shortForm);
  while (kept.length > 0 && cellWidth(hintText(kept)) > width) {
    const first = kept.reduce((lowest, item) => (dropRank(item) < dropRank(lowest) ? item : lowest));
    kept.splice(kept.indexOf(first), 1);
  }
  return kept;
}

/** The hints of an inventory area (MCP servers, Skills): movement and details while there is a row to select, the way home always. */
export function areaHintItems(selectable: boolean): HintItem[] {
  return [
    ...(selectable ? [{ keys: "↑↓ jk", label: "move" }, { keys: "?", label: "details" }] : []),
    { keys: "esc", label: "home" },
  ];
}

/**
 * The hints of a confirm dialog (a page that asks one question): Left and Right choose, Enter confirms, Escape goes back to Home, and no other key
 * does anything (the options' own keys, `y` and `n`, are not listed). While the shell is busy (the save runs) only `ctrl+c quit` works.
 */
export function confirmHintItems(active: boolean, back = "home"): HintItem[] {
  if (!active) return busyHintItems(false);
  return [
    { keys: "←→", label: "choose" },
    { keys: "enter", label: "confirm" },
    { keys: "esc", label: back },
  ];
}

/**
 * What a backup page (Create or Restore) shows: a field to type into (`enter` then does what `enter` says, and `complete` names Tab when it completes a folder), the
 * lines of the folder dialog (`enter` chooses), the list of projects (empty or not; `find` names `f` while it asks to look for the folders), or the
 * result (`scroll` when it is taller than its window).
 */
export type BackupHintState =
  | { kind: "input"; enter: string; complete?: string }
  | { kind: "choices"; enter: string }
  | { kind: "projects"; selectable: boolean; /** True while the selection is on the Restore button under the projects. */ button: boolean; find?: string }
  | { kind: "result"; scroll: boolean };

const MOVE: HintItem = { keys: "↑↓ jk", label: "move" };

/**
 * The hints of the backup pages (Create and Restore). While a pass runs (the shell is busy) Escape cancels it and is the one key listed. Escape goes back one step everywhere, so
 * it is always listed with `back`. A field takes Enter (and Tab in the typed folder); the folder dialog's lines move and Enter chooses; on a project the
 * list checks with Space (Enter does the same, and is not listed), picks another folder with `e`, and asks to look for the folders with `f` while that
 * is offered; on the Restore button Enter restores the checked ones (Space does too, and is not listed).
 */
export function backupHintItems(active: boolean, state: BackupHintState): HintItem[] {
  if (!active) return busyHintItems(true);
  const back: HintItem = { keys: "esc", label: "back" };
  if (state.kind === "input") return [{ keys: "enter", label: state.enter }, ...(state.complete === undefined ? [] : [{ keys: "tab", label: state.complete }]), back];
  if (state.kind === "choices") return [{ keys: "enter", label: state.enter }, back, MOVE];
  if (state.kind === "result") return [back, ...(state.scroll ? [{ keys: "↑↓ jk", label: "scroll" }] : [])];
  if (!state.selectable) return [back];
  if (state.button) return [{ keys: "enter", label: "restore" }, back, MOVE];
  return [{ keys: "space", label: "check" }, { keys: "e", label: "folder" }, ...(state.find === undefined ? [] : [{ keys: "f", label: state.find }]), back, MOVE];
}

/** The hints of an agent's overview: its lines are not selectable, so Escape back to Home, and `r` when it reads the account again (`refresh`). */
export function agentHintItems(refresh = false): HintItem[] {
  return [{ keys: "esc", label: "home" }, ...(refresh ? [{ keys: "r", label: "refresh" }] : [])];
}
