/**
 * The fixed status texts of the app and its hooks, defined once. A hook takes its texts from here, never from `app.tsx` or `screens/`. A text that lives in
 * a `screens/` file (`SETUP_TEXTS.saveFailed`, the question's first line) is passed into the hook instead.
 */

/** What each busy state shows with the spinner (`BUSY` in `use-busy.ts` adds whether Escape cancels it). */
export const BUSY_TEXTS = {
  syncing: "Syncing...",
  opening: "Opening...",
  saving: "Saving...",
  // The whole decision on a running session (Enter, or the menu's jump row): the fresh read, then the search in tmux or iTerm2, then the switch.
  looking: "Looking for the running session...",
  // The passes of a restore from a backup (the Restore area): the scan that lists its projects, the search for the folders of the projects that are
  // not on this machine, and the restore of the checked ones.
  scanning: "Reading the backup...",
  searching: "Looking for the folders...",
  restoring: "Restoring...",
  // The write of a new backup file (the Create page).
  writing: "Writing the backup...",
} as const;

/** The texts a sync leaves on the status line. */
export const SYNC_RESULT_TEXTS = {
  synced: "Sync finished.",
  reloadFailed: "Sync again failed: the catalog could not be read.",
} as const;

/** The texts the decision on a running session leaves on the status line. */
export const RUNNING_DECISION_TEXTS = {
  cancelled: "Cancelled.",
  switched: "Switched to the running session.",
  switchFailed: "Cannot switch to the running session.",
  notRunning: "This session is no longer running.",
} as const;

/** Every status text but `cannotSwitch`, which is the question's first line (`screens/`): `STATUS` in `app.tsx` adds it. */
export const STATUS_TEXTS = {
  syncing: BUSY_TEXTS.syncing,
  opening: BUSY_TEXTS.opening,
  saving: BUSY_TEXTS.saving,
  synced: SYNC_RESULT_TEXTS.synced,
  reading: "Reading running sessions...",
  looking: BUSY_TEXTS.looking,
  scanning: BUSY_TEXTS.scanning,
  searching: BUSY_TEXTS.searching,
  restoring: BUSY_TEXTS.restoring,
  writing: BUSY_TEXTS.writing,
  cancelled: RUNNING_DECISION_TEXTS.cancelled,
  reloadFailed: SYNC_RESULT_TEXTS.reloadFailed,
  noNewTab: "No new-tab target is available here.",
  noneHere: "No sessions in this folder, so all sessions are shown.",
  switched: RUNNING_DECISION_TEXTS.switched,
  switchFailed: RUNNING_DECISION_TEXTS.switchFailed,
  notRunning: RUNNING_DECISION_TEXTS.notRunning,
} as const;
