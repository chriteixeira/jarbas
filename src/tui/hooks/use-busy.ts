import { useRef, useState } from "react";
import { BUSY_TEXTS } from "../lib/status-texts.js";

/** The slow work that makes the shell busy: the sync, an open, a save, the decision on a running session, the passes of a restore, and the write of a backup. */
export type BusyKind = "syncing" | "opening" | "saving" | "looking" | "scanning" | "searching" | "restoring" | "writing";

/**
 * What each busy state shows with the spinner, and whether Escape cancels it. The decision on a running session, the passes of a restore, and the write
 * of a backup can be cancelled: a restore keeps the files it placed and removes the one it was writing; a stopped backup removes its partial file.
 */
export const BUSY: Record<BusyKind, { text: string; cancellable: boolean }> = {
  syncing: { text: BUSY_TEXTS.syncing, cancellable: false },
  opening: { text: BUSY_TEXTS.opening, cancellable: false },
  saving: { text: BUSY_TEXTS.saving, cancellable: false },
  looking: { text: BUSY_TEXTS.looking, cancellable: true },
  scanning: { text: BUSY_TEXTS.scanning, cancellable: true },
  searching: { text: BUSY_TEXTS.searching, cancellable: true },
  restoring: { text: BUSY_TEXTS.restoring, cancellable: true },
  writing: { text: BUSY_TEXTS.writing, cancellable: true },
};

/**
 * Whether the shell is busy, as one fact with two sides. The guard (`isBusy`) is a ref, set and read in the same tick: state only changes after
 * a render, so two keys that arrive in the same tick would otherwise both pass a screen's `active` check. The kind (`kind`, `text`, `cancellable`)
 * is state, for drawing. `begin`, `end`, and `change` keep both in step; `hide` and `release` are the two halves of `end`, for the one place that
 * frees them at different moments (Escape during a decision).
 */
export function useBusy(initial: BusyKind | undefined) {
  const [kind, setKind] = useState(initial);
  const held = useRef(initial !== undefined);

  /** Takes the shell for `next`, in the same tick. False, with nothing changed, when it is already busy. */
  function begin(next: BusyKind): boolean {
    if (held.current) return false;
    held.current = true;
    setKind(next);
    return true;
  }

  /** Frees the shell: the guard at once, the drawing with the next render. */
  function end(): void {
    held.current = false;
    setKind(undefined);
  }

  return {
    kind,
    text: kind === undefined ? undefined : BUSY[kind].text,
    cancellable: kind !== undefined && BUSY[kind].cancellable,
    begin,
    end,
    /** A new kind for work that already holds the shell (a save, then its sync). The guard is left as it is. */
    change: (next: BusyKind): void => { setKind(next); },
    /** Draws the shell free but keeps the guard: `release` ends it later. */
    hide: (): void => { setKind(undefined); },
    /** Ends the guard only, after `hide`. */
    release: (): void => { held.current = false; },
    /** The guard, for key handlers and `blocked` callbacks. */
    isBusy: (): boolean => held.current,
  };
}
