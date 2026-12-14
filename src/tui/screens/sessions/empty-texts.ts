/** The line the Sessions box shows when it has no row to draw. Fixed texts, measured in `src/status-texts.test.ts`. */
export const EMPTY_TEXTS = {
  /** No session at all, while `r` syncs (the hints list it). */
  noSessions: "No sessions. Press r to sync.",
  /** No session at all, while `r` does nothing (the shell is busy, a refresh runs, or a search is typed): the hints do not list it. */
  noSessionsNoSync: "No sessions.",
  noneInFolder: "No sessions in this folder. Press s to show all.",
  noMatch: "No session matches the search.",
  allArchived: "No sessions to show. Press a to show archived ones.",
} as const;
