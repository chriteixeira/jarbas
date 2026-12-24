import path from "node:path";
import type { RestoreResult, RestoreSelection, RestoreSummary } from "../../../../backup/restore.js";
import type { BackupProject, BackupScan, ScanFailure } from "../../../../backup/scan.js";
import { BACKUP_TEXTS, formatSize, restoreText, restoredWhere, scanText } from "../../../../backup/texts.js";
import { cellWidth, fit, fitStart, printable } from "../../../../text.js";
import { needsFolder } from "./restore-found.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

/**
 * What the user chose for one project of the scan: whether it is checked, and the folder to restore it into when that is not its own. `found` marks
 * a folder Jarbas suggested (from the search, or learned from another project) rather than one the user gave.
 */
export interface ProjectPick {
  checked: boolean;
  target?: string;
  found?: boolean;
}

/** The line of the folder dialog the user types another folder into, and the refusal of the last one. */
export interface FolderField {
  value: string;
  notice?: string;
}

/**
 * The dialog open over the list, if any: the question before the folder search, the folder dialog of one project (`check` checks the project once a
 * folder is chosen, `choice` is the selected line, `field` the typed folder once "Type another folder" was chosen), or the confirm of the restore.
 */
export type ProjectsDialog =
  | { kind: "ask" }
  | { kind: "folder"; index: number; check: boolean; choice: number; top: number; field?: FolderField }
  | { kind: "confirm" };

export type FolderDialog = Extract<ProjectsDialog, { kind: "folder" }>;

/** One line of the folder dialog: a folder found for the project, its own folder (when it exists), or the line to type another. */
export type FolderChoice = { kind: "found"; folder: string } | { kind: "keep" } | { kind: "type" };

/** Step 1: the path of the backup file. */
export interface FileStep {
  kind: "file";
  value: string;
  notice?: string;
}

/** Step 2: the password. `typed` is the file as the user typed it (Escape gives it back), `file` the absolute path it names. */
export interface PasswordStep {
  kind: "password";
  typed: string;
  file: string;
  value: string;
  notice?: string;
}

/**
 * Step 3: the projects of the scan. `scan` is the object the scan returned, never copied: the restore finds each project's sessions through it.
 * `missing`, `picks`, and `found` (the ranked folders found or learned for a project whose folder is not here) follow `scan.projects` by index.
 * `searched` is true once a folder search has ended. `selected` one past the last project is the Restore button under the list.
 */
export interface ProjectsStep {
  kind: "projects";
  typed: string;
  file: string;
  password: string;
  scan: BackupScan;
  missing: readonly boolean[];
  picks: readonly ProjectPick[];
  found: readonly (readonly string[])[];
  searched: boolean;
  selected: number;
  top: number;
  notice?: string;
  dialog?: ProjectsDialog;
}

/** Step 4: what the restore did, and why it stopped when it did. Escape goes back to the list as it was. */
export interface ResultStep {
  kind: "result";
  back: ProjectsStep;
  summary: RestoreSummary;
  failure?: string;
  top: number;
}

export type RestoreStep = FileStep | PasswordStep | ProjectsStep | ResultStep;

export const FIRST_STEP: FileStep = { kind: "file", value: "" };

/** Where typed paths start: the folder Jarbas runs in, and the home folder for `~/`. */
interface Places {
  cwd: string;
  home: string;
}

/** A typed path as an absolute one: `~` and `~/` start at home, an absolute path stays, and a relative one starts at `cwd` (when given). */
function typedPath(typed: string, home: string, cwd?: string): string | undefined {
  const text = typed.trim();
  if (text === "") return undefined;
  if (text === "~") return home;
  // `join` keeps `~//x` under home; `resolve` then drops a trailing slash (Tab leaves one), so a folder has one spelling.
  if (text.startsWith("~/")) return path.resolve(path.join(home, text.slice(2)));
  if (path.isAbsolute(text)) return path.resolve(text);
  return cwd === undefined ? undefined : path.resolve(cwd, text);
}

/** The backup file a typed path names, or undefined when nothing was typed. */
export const backupFile = (typed: string, places: Places): string | undefined => typedPath(typed, places.home, places.cwd);

/** The folder a typed target names: only an absolute path or one from `~/`. Undefined for anything else. */
export const targetFolder = (typed: string, home: string): string | undefined => typedPath(typed, home);

/**
 * The list of a fresh scan: nothing checked, the first row selected, nothing found yet. When a project's folder is not on this machine it opens
 * with the question whether to look for the folders.
 */
export function projectsStep(from: PasswordStep, scan: BackupScan, missing: readonly boolean[]): ProjectsStep {
  return {
    kind: "projects", typed: from.typed, file: from.file, password: from.value, scan, missing,
    picks: scan.projects.map(() => ({ checked: false })), found: scan.projects.map(() => []), searched: false, selected: 0, top: 0,
    dialog: missing.some((gone) => gone) ? { kind: "ask" } : undefined,
  };
}

/** Where a failed scan goes: a wrong password and a stop ask for the password again; any other failure is about the file, so its step. */
export function afterScanFailure(from: PasswordStep, failure: ScanFailure): FileStep | PasswordStep {
  const notice = scanText(failure);
  if (failure.code === "interrupted" || failure.read.code === "wrong-password") return { ...from, value: "", notice };
  return { kind: "file", value: from.typed, notice };
}

/** Where a restore goes: a refusal (nothing written) back to the list with its text, a stop or the end to the result. */
export function afterRestore(from: ProjectsStep, result: RestoreResult): ProjectsStep | ResultStep {
  if (result.ok) return { kind: "result", back: from, summary: result.summary, top: 0 };
  if (result.summary === undefined) return { ...from, notice: restoreText(result.failure) };
  return { kind: "result", back: from, summary: result.summary, failure: restoreText(result.failure), top: 0 };
}

/** Escape: undefined from the file step and from the list (the page is left, back to Settings, which forgets the password and the scan); the password goes back to the file, the result to the list. */
export function stepBack(step: RestoreStep): RestoreStep | undefined {
  switch (step.kind) {
    case "file": return undefined;
    case "password": return { kind: "file", value: step.typed };
    case "projects": return undefined;
    case "result": return { ...step.back, notice: undefined };
  }
}

export const checkedCount = (step: ProjectsStep): number => step.picks.filter((pick) => pick.checked).length;

/** True while the selection is on the Restore button under the list, which is there only while a project is checked. */
export const onButton = (step: ProjectsStep): boolean => step.selected === step.scan.projects.length && checkedCount(step) > 0;

/** How many lines the selection moves over: the projects, and the button while it is there. */
export const selectableCount = (step: ProjectsStep): number => step.scan.projects.length + (checkedCount(step) > 0 ? 1 : 0);

/** The pick of one row, replaced. With nothing checked any more the button goes, and a selection on it goes back to the last project. */
function withPick(step: ProjectsStep, index: number, pick: ProjectPick): ProjectsStep {
  const next = { ...step, notice: undefined, picks: step.picks.map((item, at) => (at === index ? pick : item)) };
  return next.selected >= selectableCount(next) ? { ...next, selected: Math.max(0, selectableCount(next) - 1) } : next;
}

/** True while a row still needs a folder and no search has ended: `f` then asks again whether to look for the folders. */
export const canSearch = (step: ProjectsStep): boolean => !step.searched && step.scan.projects.some((_, index) => needsFolder(step, index));

/** The lines of the folder dialog of one project: the folders found for it, its own folder when it exists here, and the line to type another. */
export function folderChoices(step: ProjectsStep, index: number): FolderChoice[] {
  const found = (step.found[index] ?? []).map((folder): FolderChoice => ({ kind: "found", folder }));
  return [...found, ...(step.missing[index] === true ? [] : [{ kind: "keep" } as const]), { kind: "type" }];
}

/** The typed line of the folder dialog, holding the row's folder as it is now. */
function fieldOf(step: ProjectsStep, index: number): FolderField {
  return { value: step.picks[index]?.target ?? step.scan.projects[index]?.folder ?? "" };
}

/**
 * The folder dialog of the selected row, on the line of the folder it has now: a found one, the original one, or the line to type another for a folder
 * that was typed. With nothing but the line to type another, it opens on the typed line.
 */
export function openFolder(step: ProjectsStep, check: boolean): ProjectsStep {
  const index = step.selected;
  const project = step.scan.projects[index];
  if (project === undefined) return step;
  const choices = folderChoices(step, index);
  const target = step.picks[index]?.target;
  const current = choices.findIndex((choice) => (choice.kind === "found" ? choice.folder === target : (choice.kind === "keep") === (target === undefined)));
  const dialog: FolderDialog = { kind: "folder", index, check, choice: Math.max(0, current), top: 0 };
  return { ...step, notice: undefined, dialog: choices.length === 1 ? { ...dialog, field: fieldOf(step, index) } : dialog };
}

/**
 * Space: unchecks a checked row; checks one that can be restored; and for a row whose folder is not on this machine and that has no other folder yet,
 * opens the folder dialog (the row is checked once a folder is chosen).
 */
export function toggled(step: ProjectsStep): ProjectsStep {
  const pick = step.picks[step.selected];
  if (pick === undefined) return step;
  if (pick.checked) return withPick(step, step.selected, { ...pick, checked: false });
  if (step.missing[step.selected] === true && pick.target === undefined) return openFolder(step, true);
  return withPick(step, step.selected, { ...pick, checked: true });
}

/** A folder that exists was chosen in the dialog: it is the row's folder (none when it is the project's own), given by the user, and the dialog closes. */
export function withTarget(step: ProjectsStep, dialog: FolderDialog, target: string): ProjectsStep {
  const project = step.scan.projects[dialog.index];
  const pick = step.picks[dialog.index];
  if (project === undefined || pick === undefined) return { ...step, dialog: undefined };
  const next = withPick(step, dialog.index, { checked: pick.checked || dialog.check, target: target === project.folder ? undefined : target });
  return { ...next, dialog: undefined };
}

/** Enter on a line of the folder dialog: a found folder or the project's own is taken at once; "Type another folder" opens the typed line. */
export function chosen(step: ProjectsStep, dialog: FolderDialog): ProjectsStep {
  const choice = folderChoices(step, dialog.index)[dialog.choice];
  const project = step.scan.projects[dialog.index];
  if (choice === undefined || project === undefined) return step;
  if (choice.kind === "found") return withTarget(step, dialog, choice.folder);
  if (choice.kind === "keep") return withTarget(step, dialog, project.folder);
  return { ...step, dialog: { ...dialog, field: fieldOf(step, dialog.index) } };
}

/** Escape in the folder dialog: from the typed line back to the lines, or out of the dialog with nothing changed when there are no other lines. */
export function folderBack(step: ProjectsStep, dialog: FolderDialog): ProjectsStep {
  if (dialog.field !== undefined && folderChoices(step, dialog.index).length > 1) return { ...step, dialog: { ...dialog, field: undefined } };
  return { ...step, dialog: undefined };
}

/** Enter or Space on the Restore button: asks to confirm, or says to check a project first when none is. */
export function asked(step: ProjectsStep): ProjectsStep {
  return checkedCount(step) === 0 ? { ...step, notice: RESTORE_TEXTS.noneChecked } : { ...step, dialog: { kind: "confirm" }, notice: undefined };
}

/** What the restore is asked for: each checked project, by store and name, and the folder to restore it into. */
export function selectionsOf(step: ProjectsStep): RestoreSelection[] {
  return step.scan.projects.flatMap((project, index) => {
    const pick = step.picks[index];
    return pick?.checked === true ? [{ source: project.source, key: project.key, target: pick.target ?? project.folder }] : [];
  });
}

/**
 * A row's text in `width` cells: the folder (or the folder `as` the new one), its sessions and size, then what leads to the note, and the note: that
 * its folder is not here, how many were found for it, or that the folder it shows was found. The lead is part of `main` so only the note takes a
 * colour; `quiet` notes are drawn dim, the others in the warning colour.
 */
interface RowText {
  main: string;
  note: string;
  quiet: boolean;
}

function rowNote(pick: ProjectPick, missing: boolean, found: number): { lead: string; note: string; quiet: boolean } {
  if (pick.target !== undefined) return pick.found === true ? { lead: " ", note: RESTORE_TEXTS.foundMark, quiet: true } : { lead: "", note: "", quiet: false };
  if (!missing) return { lead: "", note: "", quiet: false };
  return { lead: RESTORE_TEXTS.noteLead, note: found > 0 ? RESTORE_TEXTS.foldersFound(found) : RESTORE_TEXTS.folderNotFound, quiet: false };
}

/** Cells the new folder keeps at least when a moved row is cut: the ellipsis and one character. Below that the whole folder part is cut as any row's. */
const MIN_NEW_CELLS = 2;

/**
 * `old as new` in `room` cells: the old folder is cut from its start first, down to its last segment after an ellipsis (`…/bga`), then the new one
 * from its start, so the project's name, `as`, and the end of the new folder stay. Undefined when the new folder would keep less than `MIN_NEW_CELLS`.
 */
function movedWithin(folder: string, target: string, room: number): string | undefined {
  const old = printable(folder);
  const next = printable(target);
  const whole = BACKUP_TEXTS.restore.moved(old, next);
  if (cellWidth(whole) <= room) return whole;
  const between = cellWidth(BACKUP_TEXTS.restore.moved("", ""));
  const keep = Math.min(cellWidth(old), cellWidth(old.slice(old.lastIndexOf("/"))) + 1);
  const oldCells = Math.max(keep, room - between - cellWidth(next));
  const newCells = room - between - oldCells;
  return newCells < MIN_NEW_CELLS ? undefined : BACKUP_TEXTS.restore.moved(fitStart(old, oldCells), fitStart(next, newCells));
}

/**
 * The folder part is cut from its start first, so the counts and the note stay readable. A row with another folder (`old as new`) is cut by
 * `movedWithin`, so both folders' ends and `as` stay, as long as the new folder keeps a little room.
 */
export function rowText(project: BackupProject, pick: ProjectPick, missing: boolean, found: number, width: number): RowText {
  const { lead, note, quiet } = rowNote(pick, missing, found);
  const tail = cellWidth(lead + note);
  const where = restoredWhere(project.folder, pick.target ?? project.folder, printable);
  const line = (folder: string): string => BACKUP_TEXTS.list.project(folder, project.sessions, formatSize(project.bytes));
  const rest = cellWidth(line("")) + tail;
  const moved = pick.target !== undefined && pick.target !== project.folder && rest < width ? movedWithin(project.folder, pick.target, width - rest) : undefined;
  if (moved !== undefined) return { main: line(moved) + lead, note, quiet };
  const counts = rest < width ? line(fitStart(where, width - rest)) : fit(line(where), Math.max(0, width - tail), false);
  return { main: counts + lead, note, quiet };
}
