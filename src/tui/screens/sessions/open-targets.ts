import type { Availability, Terminal, TerminalAction } from "../../../launch/terminal.js";
import type { OpenId } from "../../lib/open-id.js";

/** Where a session can be opened: here (two ways), or one action of a terminal. */
export type OpenTargetId = OpenId;

/** One line of the "Open in" menu. The menu is built from a list of these, which comes from the list of terminals. */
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
/** The direct key of a new tab: the first available target of `newTabOrder`. */
export const NEW_TAB_SHORTCUT = "shift+enter";

function gated({ id, label }: TerminalAction, availability: Availability): OpenTarget {
  return availability.available ? { id, label, available: true } : { id, label, available: false, reasonUnavailable: availability.reason };
}

/** Which targets Shift+Enter tries, in order: the new tab of each terminal that has one, in the order of the list. Pure. */
export function newTabOrder(terminals: readonly Terminal[]): OpenTargetId[] {
  return terminals.flatMap((terminal) => (terminal.newTab === undefined ? [] : [terminal.newTab]));
}

/** The target Shift+Enter opens: the first available one of `order`, or undefined when none is. Pure. */
export function newTabTarget(targets: readonly OpenTarget[], order: readonly OpenTargetId[]): OpenTarget | undefined {
  for (const id of order) {
    const target = targets.find((candidate) => candidate.id === id);
    if (target?.available) return target;
  }
  return undefined;
}

/**
 * The open targets in menu order: the two ways of opening here, then every action of every terminal in the order of the list, each available as
 * its terminal is. Pure: it starts nothing and reads nothing. The row that Ctrl+Enter and the row that Shift+Enter would open carry that key as
 * `shortcut`, so the menu shows the key on the row it really picks.
 */
export function openTargets(terminals: readonly Terminal[]): OpenTarget[] {
  const targets: OpenTarget[] = [
    { id: "here", label: "Here, return to Jarbas after", available: true },
    { id: "here-quit", label: "Here, quit Jarbas after", available: true, shortcut: QUIT_SHORTCUT },
    ...terminals.flatMap((terminal) => terminal.actions.map((action) => gated(action, terminal.availability))),
  ];
  const newTab = newTabTarget(targets, newTabOrder(terminals));
  return targets.map((target) => (target === newTab ? { ...target, shortcut: NEW_TAB_SHORTCUT } : target));
}

/** The menu rows for a session that runs: the jump row first, then the targets as they are. Pure. */
export function withJump(targets: readonly OpenTarget[]): MenuItem[] {
  return [{ id: "jump", label: JUMP_LABEL, available: true }, ...targets];
}
