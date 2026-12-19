import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import type { DialogOption } from "../../../components/confirm-dialog.js";

/** `1 project`, `2 projects`. */
const projects = (count: number): string => `${count} ${count === 1 ? "project" : "projects"}`;

/**
 * The fixed texts of the Restore page. The lines that say what `jarbas backup list` and `restore` say come from `BACKUP_TEXTS`; these are the
 * page's own. No path, session id, or password in any of them: a project folder is data, drawn beside them.
 */
export const RESTORE_TEXTS = {
  title: "Restore",
  askFile: "Path of the backup file (from this folder, or ~/ for your home):",
  askPassword: BACKUP_TEXTS.askExisting.trimEnd(),
  askTarget: "Restore this project into another folder (absolute, or ~/):",
  /** The project whose folder is being picked, under the field. */
  forProject: (folder: string) => `Project: ${folder}`,
  noFile: "Type the path of the backup file.",
  badTarget: "Type the absolute path of a folder that exists on this machine.",
  pick: "Check the projects to restore. A file already there is never replaced.",
  checked: (checked: number, total: number) => `${checked} of ${total} checked`,
  /** After a project whose folder is not on this machine and that has no other folder yet. */
  folderNotFound: "folder not found",
  /** Between a row's counts and its note: drawn in the row's own colour, not the note's. */
  noteLead: ", ",
  /** The row under the projects that restores the checked ones: with the count when something is checked, else dim with what to do first. */
  button: (count: number) => `[ Restore ${projects(count)} ]`,
  buttonIdle: "[ Restore ]",
  buttonIdleNote: "  check a project first",
  noneChecked: "Check at least one project first.",
  results: "What each project got back:",
  sync: "To see them in Sessions, press r on Home to sync (needs Read sessions).",
  enter: { file: "next", password: "read", target: "use folder" },
  confirm: {
    heading: (count: number) => `Restore ${projects(count)}?`,
    lines: [
      "Jarbas writes their session files into the session folders of",
      "Claude Code. A file that is already there is never replaced.",
    ],
    question: "Restore now?",
  },
} as const;

/** The confirm dialog's answers: Yes restores, No goes back to the list. */
export const CONFIRM_OPTIONS: readonly DialogOption[] = [
  { id: "yes", label: "Yes", key: "y" },
  { id: "no", label: "No", key: "n" },
];
