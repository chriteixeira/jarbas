import { FIND_LIMITS } from "../../../../backup/find-folders.js";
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
  /** The folder dialog of one project, under its original folder: the lines to pick from, and the last one, which becomes the typed folder. */
  intoFolder: "Restore this project into:",
  keepOriginal: "Keep the original folder",
  typeAnother: "Type another folder",
  noFile: "Type the path of the backup file.",
  badTarget: "Type the absolute path of a folder that exists on this machine.",
  pick: "Check the projects to restore. A file already there is never replaced.",
  checked: (checked: number, total: number) => `${checked} of ${total} checked`,
  /** After a project whose folder is not on this machine and that has no other folder yet. */
  folderNotFound: "folder not found",
  /** After a project whose folder is not here, with several folders found and none plainly the best (or one, no longer its folder). */
  foldersFound: (count: number) => `${count} ${count === 1 ? "folder" : "folders"} found`,
  /** After the folder of a project when Jarbas found it (the search, or the move of another project), not the user. */
  foundMark: "(found)",
  /** Between a row's counts and its note: drawn in the row's own colour, not the note's. */
  noteLead: ", ",
  /** The button under the list that restores the checked ones, there only while a project is checked. */
  button: (count: number) => `[ Restore ${projects(count)} ]`,
  noneChecked: "Check at least one project first.",
  results: "What each project got back:",
  sync: "To see them in Sessions, press r on Home to sync (needs Read sessions).",
  enter: { file: "next", password: "read", target: "use folder", choose: "choose" },
  /** The hint of `f` on the list, and of Tab in the typed folder. */
  find: "find folders",
  complete: "complete",
  /** The question after the scan, when the folder of a project is not on this machine. Nothing is listed before Yes. */
  search: {
    heading: (count: number) => (count === 1 ? "The folder of 1 project is not on this machine." : `The folders of ${projects(count)} are not on this machine.`),
    lines: [
      `Jarbas reads folder names under your home, ${FIND_LIMITS.depth} levels deep, and`,
      "keeps nothing. It skips hidden folders, Library, node_modules,",
      "Desktop, Documents, Downloads, Pictures, Music, and Movies.",
    ],
    question: "Look for the project folders on this machine?",
  },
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
