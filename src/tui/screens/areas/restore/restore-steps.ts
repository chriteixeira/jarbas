import path from "node:path";
import type { RestoreResult, RestoreSelection, RestoreSummary } from "../../../../backup/restore.js";
import type { BackupProject, BackupScan, ScanFailure } from "../../../../backup/scan.js";
import { BACKUP_TEXTS, formatSize, restoreText, restoredWhere, scanText } from "../../../../backup/texts.js";
import { cellWidth, fit, fitStart, printable } from "../../../../text.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

/** What the user chose for one project of the scan: whether it is checked, and the folder to restore it into when that is not its own. */
interface ProjectPick {
  checked: boolean;
  target?: string;
}

/** The field for another folder of one project, open over the list. `check` checks the project once a folder is accepted (Space opened it). */
export interface TargetField {
  index: number;
  value: string;
  check: boolean;
  notice?: string;
}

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
 * `missing` and `picks` follow `scan.projects` by index.
 */
export interface ProjectsStep {
  kind: "projects";
  typed: string;
  file: string;
  password: string;
  scan: BackupScan;
  missing: readonly boolean[];
  picks: readonly ProjectPick[];
  selected: number;
  top: number;
  notice?: string;
  field?: TargetField;
  confirming: boolean;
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
  if (text.startsWith("~/")) return path.join(home, text.slice(2));
  if (path.isAbsolute(text)) return path.resolve(text);
  return cwd === undefined ? undefined : path.resolve(cwd, text);
}

/** The backup file a typed path names, or undefined when nothing was typed. */
export const backupFile = (typed: string, places: Places): string | undefined => typedPath(typed, places.home, places.cwd);

/** The folder a typed target names: only an absolute path or one from `~/`. Undefined for anything else. */
export const targetFolder = (typed: string, home: string): string | undefined => typedPath(typed, home);

/** The list of a fresh scan: nothing checked, the first row selected. */
export function projectsStep(from: PasswordStep, scan: BackupScan, missing: readonly boolean[]): ProjectsStep {
  return {
    kind: "projects", typed: from.typed, file: from.file, password: from.value, scan, missing,
    picks: scan.projects.map(() => ({ checked: false })), selected: 0, top: 0, confirming: false,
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

/** Escape: one step back, or undefined from the first step (Home). The password and the scan are dropped on the way back. */
export function stepBack(step: RestoreStep): RestoreStep | undefined {
  switch (step.kind) {
    case "file": return undefined;
    case "password": return { kind: "file", value: step.typed };
    case "projects": return { kind: "password", typed: step.typed, file: step.file, value: "" };
    case "result": return { ...step.back, notice: undefined };
  }
}

/** The pick of one row, replaced. */
function withPick(step: ProjectsStep, index: number, pick: ProjectPick): ProjectsStep {
  return { ...step, notice: undefined, picks: step.picks.map((item, at) => (at === index ? pick : item)) };
}

/** The field for another folder of the selected row, holding its folder as it is now. */
export function openField(step: ProjectsStep, check: boolean): ProjectsStep {
  const project = step.scan.projects[step.selected];
  if (project === undefined) return step;
  return { ...step, notice: undefined, field: { index: step.selected, value: step.picks[step.selected]?.target ?? project.folder, check } };
}

/**
 * Space: unchecks a checked row; checks one that can be restored; and for a row whose folder is not on this machine and that has no other folder yet,
 * opens the field (the row is checked once a folder is accepted).
 */
export function toggled(step: ProjectsStep): ProjectsStep {
  const pick = step.picks[step.selected];
  if (pick === undefined) return step;
  if (pick.checked) return withPick(step, step.selected, { ...pick, checked: false });
  if (step.missing[step.selected] === true && pick.target === undefined) return openField(step, true);
  return withPick(step, step.selected, { ...pick, checked: true });
}

/** A folder that exists was accepted in the field: it is the row's target (none when it is the project's own folder), and the field closes. */
export function withTarget(step: ProjectsStep, field: TargetField, target: string): ProjectsStep {
  const project = step.scan.projects[field.index];
  const pick = step.picks[field.index];
  if (project === undefined || pick === undefined) return { ...step, field: undefined };
  const next = withPick(step, field.index, { checked: pick.checked || field.check, target: target === project.folder ? undefined : target });
  return { ...next, field: undefined };
}

export const checkedCount = (step: ProjectsStep): number => step.picks.filter((pick) => pick.checked).length;

/** True while the selection is on the Restore row, which comes after the last project. */
export const onButton = (step: ProjectsStep): boolean => step.selected === step.scan.projects.length;

/** Enter or Space on the Restore row: asks to confirm, or says to check a project first when none is. */
export function asked(step: ProjectsStep): ProjectsStep {
  return checkedCount(step) === 0 ? { ...step, notice: RESTORE_TEXTS.noneChecked } : { ...step, confirming: true, notice: undefined };
}

/** What the restore is asked for: each checked project, by store and name, and the folder to restore it into. */
export function selectionsOf(step: ProjectsStep): RestoreSelection[] {
  return step.scan.projects.flatMap((project, index) => {
    const pick = step.picks[index];
    return pick?.checked === true ? [{ source: project.source, key: project.key, target: pick.target ?? project.folder }] : [];
  });
}

/**
 * A row's text in `width` cells: the folder (or the folder `as` the new one), its sessions and size, then the comma that leads to the note, and the
 * note when its folder is not here. The comma is part of `main` so only the note takes a colour.
 */
interface RowText {
  main: string;
  note: string;
}

/** The folder part is cut from its start first, so the counts and the note stay readable. */
export function rowText(project: BackupProject, pick: ProjectPick, missing: boolean, width: number): RowText {
  const note = missing && pick.target === undefined ? RESTORE_TEXTS.folderNotFound : "";
  const lead = note === "" ? "" : RESTORE_TEXTS.noteLead;
  const tail = cellWidth(lead + note);
  const where = restoredWhere(project.folder, pick.target ?? project.folder, printable);
  const line = (folder: string): string => BACKUP_TEXTS.list.project(folder, project.sessions, formatSize(project.bytes));
  const rest = cellWidth(line("")) + tail;
  const counts = rest < width ? line(fitStart(where, width - rest)) : fit(line(where), Math.max(0, width - tail), false);
  return { main: counts + lead, note };
}
