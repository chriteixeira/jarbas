import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import type { DialogOption } from "../../../components/confirm-dialog.js";

/**
 * The fixed texts of the Create page. The refusals, the password rules, and the summary lines are the ones `jarbas backup create` prints (`BACKUP_TEXTS`);
 * these are the page's own. No path or password in any of them: the backup file as typed is data, drawn beside them.
 */
export const CREATE_TEXTS = {
  title: "Create a backup",
  askFile: "Path of the new backup file (from this folder, or ~/ for your home):",
  askPassword: BACKUP_TEXTS.askNew.trimEnd(),
  askAgain: BACKUP_TEXTS.askAgain.trimEnd(),
  noFile: "Type the path of the new backup file.",
  /** Above the backup file as typed, while it is written and after a failure. */
  file: "The backup file:",
  /** Above the line per store of a backup that was written. */
  holds: "What the backup holds:",
  enter: { file: "next", password: "next", again: "next" },
  /** The question before the write: close the CLIs, and keep the password. */
  confirm: {
    heading: "Close the coding agent CLIs first.",
    lines: [
      "Their databases may be mid-write while they run.",
      "A lost password cannot be recovered: nobody can open the backup",
      "without it, Jarbas included.",
    ],
    question: "Write the backup now?",
  },
} as const;

/** The confirm dialog's answers: Yes writes, No goes back to the second password. */
export const CREATE_OPTIONS: readonly DialogOption[] = [
  { id: "yes", label: "Yes", key: "y" },
  { id: "no", label: "No", key: "n" },
];
