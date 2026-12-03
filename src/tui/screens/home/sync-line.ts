import { formatTime } from "../../lib/date.js";

/** What the start-up sync or a `r` sync came to, as the CLI reports it (`runSync`'s kind, with the time of a finished one). */
export type SyncOutcome =
  | { kind: "finished"; at: string }
  | { kind: "manual" }
  | { kind: "nothing" }
  | { kind: "skipped" };

/** What the sync line on Home says. `skipped` carries one of the existing fixed short texts (the not-set-up hint, a sync error, or a failed reload). */
export type SyncState =
  | { kind: "running" }
  | { kind: "finished"; at: string; notices: number }
  | { kind: "manual" }
  | { kind: "nothing" }
  | { kind: "skipped"; text: string };

/** The fixed texts of the sync line. Each is at most 78 characters, also with the longest time and a big count: `status-texts.test.ts` measures them. */
export const SYNC_TEXTS = {
  running: "Sync: running",
  manual: "Sync: manual (press r)",
  nothing: "Sync: nothing to sync",
  skipped: "Sync: skipped",
  finished: (time: string, notices: number): string => {
    const base = time === "" ? "Sync: finished" : `Sync: finished at ${time}`;
    if (notices === 0) return base;
    return `${base} (${String(notices)} ${notices === 1 ? "notice" : "notices"})`;
  },
};

/**
 * The state of the sync line after a sync that was reported as `outcome`, with the notices it returned. No outcome (data that
 * carries none) says nothing ran. The text of a skipped sync is its one notice, which is already a fixed short text.
 */
export function syncState(outcome: SyncOutcome | undefined, notices: readonly string[]): SyncState {
  if (outcome === undefined) return { kind: "nothing" };
  if (outcome.kind === "finished") return { kind: "finished", at: outcome.at, notices: notices.length };
  if (outcome.kind === "skipped") return { kind: "skipped", text: notices[0] ?? SYNC_TEXTS.skipped };
  return outcome;
}

/** The one line, never a path. */
export function syncLine(state: SyncState, timeZone?: string): string {
  switch (state.kind) {
    case "running": return SYNC_TEXTS.running;
    case "manual": return SYNC_TEXTS.manual;
    case "nothing": return SYNC_TEXTS.nothing;
    case "skipped": return state.text;
    case "finished": return SYNC_TEXTS.finished(formatTime(state.at, timeZone), state.notices);
  }
}
