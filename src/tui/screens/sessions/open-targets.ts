import type { ItermAvailability } from "../../../launch/iterm.js";
import type { TmuxAvailability } from "../../../launch/tmux.js";

/** Where a session can be opened. */
export type OpenTargetId = "here" | "here-quit" | "tmux-window" | "tmux-split" | "iterm-tab" | "iterm-window";

/** One line of the "Open in" menu. The menu is built from a list of these, so a new way of opening is one more item. */
export interface OpenTarget {
  id: OpenTargetId;
  /** The text shown in the menu. Fixed. */
  label: string;
  /** False when this target cannot be used now. It is shown dim with its reason and cannot be confirmed. */
  available: boolean;
  /** Why it is unavailable. Fixed text, never a path or a session ID. */
  reasonUnavailable?: string;
  /** The list's direct key for this target (`ctrl+enter`, `shift+enter`), shown dim at the right of its row when there is room. */
  shortcut?: string;
}

/**
 * The first row of the menu for a session that runs: it jumps to the running session. It is not an `OpenTargetId` (it opens nothing), so `openTarget` and
 * `launch` never see it. It is always available.
 */
export interface JumpItem {
  id: "jump";
  label: string;
  available: true;
  reasonUnavailable?: undefined;
  shortcut?: undefined;
}

/** One row of the "Open in" menu: a way to open a copy, or the jump to the running session. */
export type MenuItem = OpenTarget | JumpItem;

/** The text of the jump row. The words carry its meaning, as its colour is only a help. */
export const JUMP_LABEL = "Session already running. Jump to it";

/** The direct key of "Here, quit Jarbas after". */
export const QUIT_SHORTCUT = "ctrl+enter";
/** The direct key of a new tab: the first available target of `NEW_TAB_ORDER`. */
export const NEW_TAB_SHORTCUT = "shift+enter";
/** Which targets Shift+Enter tries, in order: a tmux window first (Jarbas runs inside tmux), else an iTerm2 tab. */
const NEW_TAB_ORDER: readonly OpenTargetId[] = ["tmux-window", "iterm-tab"];

function gated(id: OpenTargetId, label: string, availability: TmuxAvailability | ItermAvailability): OpenTarget {
  return availability.available ? { id, label, available: true } : { id, label, available: false, reasonUnavailable: availability.reason };
}

/** The target Shift+Enter opens: the first available one of `NEW_TAB_ORDER`, or undefined when none is. Pure. */
export function newTabTarget(targets: readonly OpenTarget[]): OpenTarget | undefined {
  for (const id of NEW_TAB_ORDER) {
    const target = targets.find((candidate) => candidate.id === id);
    if (target?.available) return target;
  }
  return undefined;
}

/**
 * The open targets in menu order. Pure: it starts nothing and reads nothing. The tmux ones follow
 * `tmux`, the iTerm2 ones `iterm`. The row that Ctrl+Enter and the row that Shift+Enter would open
 * carry that key as `shortcut`, so the menu shows the key on the row it really picks.
 */
export function openTargets(tmux: TmuxAvailability, iterm: ItermAvailability): OpenTarget[] {
  const targets: OpenTarget[] = [
    { id: "here", label: "Here, return to Jarbas after", available: true },
    { id: "here-quit", label: "Here, quit Jarbas after", available: true, shortcut: QUIT_SHORTCUT },
    gated("tmux-window", "New tmux window", tmux),
    gated("tmux-split", "New tmux split", tmux),
    gated("iterm-tab", "New iTerm2 tab", iterm),
    gated("iterm-window", "New iTerm2 window", iterm),
  ];
  const newTab = newTabTarget(targets);
  return targets.map((target) => (target === newTab ? { ...target, shortcut: NEW_TAB_SHORTCUT } : target));
}

/** The menu rows for a session that runs: the jump row first, then the targets as they are. Pure. */
export function withJump(targets: readonly OpenTarget[]): MenuItem[] {
  return [{ id: "jump", label: JUMP_LABEL, available: true }, ...targets];
}
