import type { DialogOption } from "../../components/confirm-dialog.js";

/**
 * The words of the question Enter asks on a session that already runs where Jarbas cannot switch to it. Every line is at most 66 characters
 * (`CARD_TEXT_MAX`), so it is never cut at 80 columns.
 */
export const ALREADY_RUNNING_TEXT = {
  title: "Sessions",
  heading: "Already running",
  lines: ["Jarbas cannot switch to the terminal where it runs."],
  question: "This session is already running. Open another copy?",
} as const;

/** Yes (`y`) opens it as Enter did before; No (`n`) does nothing. No is selected when the question opens, so a stray Enter opens no second copy. */
export const ALREADY_RUNNING_OPTIONS: readonly DialogOption[] = [{ id: "yes", label: "Yes", key: "y" }, { id: "no", label: "No", key: "n" }];
/** The index of No in `ALREADY_RUNNING_OPTIONS`. */
export const ALREADY_RUNNING_INITIAL = 1;
