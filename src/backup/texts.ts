import type { ReadFailure } from "./archive.js";
import type { BackupSummary, CreateFailure, SourceSummary } from "./create.js";
import type { ProjectRestore, RestoreFailure, RestoreSummary } from "./restore.js";
import type { BackupScan, ScanFailure } from "./scan.js";

/** The shortest password `backup` accepts, in characters. */
const MIN_PASSWORD_LENGTH = 8;

const errnoSuffix = (errno: string | undefined): string => (errno === undefined ? "" : ` (${errno})`);

/** `1 file`, `2 files`. */
const counted = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

/**
 * Every text of `jarbas backup` and of the Create and Restore pages. Counts, sizes, the backup file's name, and system error codes only: never a
 * session id, a file or folder name from a store, a title, or file contents. `list` and `restore` also show project folders, made safe
 * for the terminal by the caller.
 */
export const BACKUP_TEXTS = {
  closeClis: "Close the coding agent CLIs while this runs: their databases may be mid-write.",
  askNew: "Password for the backup: ",
  askAgain: "Type the password again: ",
  askExisting: "Password of the backup: ",
  noTerminal: "No terminal to ask for the password on. Use --password-file.",
  cancelled: "Stopped. Nothing was written.",
  mismatch: "The two passwords do not match.",
  tooShort: `The password must have at least ${MIN_PASSWORD_LENGTH} characters.`,
  passwordFile: "Could not read the password file.",
  create: {
    exists: "The backup file already exists. Choose another name.",
    "partial-exists": "A .partial file for this backup name already exists. Remove it first.",
    "no-folder": "The folder for the backup file does not exist.",
    "inside-source": "The backup file cannot go inside a folder that is backed up.",
    empty: "Nothing to back up: no session files were found.",
    interrupted: "Stopped. No backup was written.",
    "read-failed": (code: string) => `Could not read a session file${code}. No backup was written.`,
    "write-failed": (code: string) => `Could not write the backup file${code}. No backup was written.`,
  } satisfies Record<CreateFailure["code"], string | ((code: string) => string)>,
  read: {
    unreadable: (code: string) => `Could not read the backup file${code}.`,
    "not-backup": "This file is not a Jarbas backup.",
    "unknown-format": "This backup uses a format this Jarbas cannot read. Update Jarbas.",
    "wrong-password": "Wrong password.",
    damaged: "The backup is damaged or was changed: a part of it failed its check.",
    truncated: "The backup is incomplete: the file ends too early.",
    "unsafe-path": "The backup holds a file path that is not safe.",
    checksum: "A file in the backup does not match its checksum.",
    invalid: "The backup holds data this Jarbas cannot read.",
  } satisfies Record<ReadFailure["code"], string | ((code: string) => string)>,
  /** Said once after a backup is made (the CLI and the Create page) and once on a backup's list: files of some stores are kept, but only the others can be restored. */
  disclaimer: {
    holds: (names: string) => `The backup also holds files of ${names}.`,
    only: (names: string) => `Only ${names} sessions can be restored for now.`,
  },
  /**
   * The short form of the disclaimer and of the count with no readable folder, as one line for the Restore area's status line. The restorable stores
   * come first, so the part that matters most is whole at 80 columns.
   */
  status: {
    only: (names: string) => `Only ${names} can be restored now.`,
    also: (names: string) => `Also backed up: ${names}.`,
    none: (names: string) => `Backed up, not restorable yet: ${names}.`,
    noFolder: (projects: number) => `${counted(projects, "project")} with no readable folder.`,
  },
  written: (size: string, name: string) => `Backup written: ${size}, ${name}`,
  verified: (size: string, name: string) => `Backup verified, every file checks: ${size}, ${name}`,
  scanStopped: "Stopped. Nothing was restored.",
  list: {
    project: (folder: string, sessions: number, size: string) => `${folder}: ${counted(sessions, "session")}, ${size}`,
    noFolder: (projects: number) => `${counted(projects, "project")} with no readable folder, cannot be restored.`,
    none: "No project in this backup can be restored.",
  },
  restore: {
    needsProject: "Name a project with --project. Run jarbas backup list to see them.",
    asNeedsOne: "Use --as with exactly one --project.",
    noFolder: "The project folder does not exist here. Use --as to choose another folder.",
    noAsFolder: "The folder given with --as does not exist.",
    moved: (from: string, to: string) => `${from} as ${to}`,
    project: (where: string, files: number, size: string, existing: number) => `${where}: ${counted(files, "file")} restored, ${size}, ${existing} already there`,
    skipped: (count: number) => `, ${count} skipped`,
    skippedWhy: "Skipped files had a link in their way. Nothing is written through a link.",
    total: (files: number, size: string, existing: number) => `Total: ${counted(files, "file")} restored, ${size}, ${existing} already there`,
    "unknown-project": "No project in this backup has that folder. Run jarbas backup list.",
    "bad-target": "The folder to restore into must be an absolute path.",
    duplicate: "A project or a folder to restore into is named twice.",
    "unsafe-store": "The session folder of the CLI is a link or not a folder. Nothing was restored.",
    interrupted: "Stopped. The files restored before the stop were kept.",
    "write-failed": (code: string) => `Could not write a restored file${code}. The files restored before were kept.`,
  } satisfies Record<Exclude<RestoreFailure["code"], "read-failed">, string | ((code: string) => string)> & Record<string, unknown>,
} as const;

/** Makes a folder from the backup safe to show: the CLI escapes control characters, the TUI replaces them. */
type Safe = (folder: string) => string;

/** True when `password` is long enough for a backup: no backup has a shorter one. */
export const longEnoughPassword = (password: string): boolean => [...password].length >= MIN_PASSWORD_LENGTH;

/** A size in decimal units, one decimal place above bytes. */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit] ?? "TB"}`;
}

/** One store of a backup: its label, its files and size, and what was skipped. */
export function sourceLine(source: SourceSummary): string {
  const files = source.files === 0 ? "no files" : `${source.files} ${source.files === 1 ? "file" : "files"}, ${formatSize(source.bytes)}`;
  return `${source.label}: ${files}${source.skipped > 0 ? `, ${source.skipped} skipped` : ""}`;
}

/** A text of the table, with the system error code where the text has a place for it. */
export const withCode = (text: string | ((code: string) => string), errno: string | undefined): string => (typeof text === "string" ? text : text(errnoSuffix(errno)));

export const readText = (failure: ReadFailure): string => withCode(BACKUP_TEXTS.read[failure.code], failure.errno);

export const createText = (failure: CreateFailure): string => withCode(BACKUP_TEXTS.create[failure.code], "errno" in failure ? failure.errno : undefined);

export const scanText = (failure: ScanFailure): string => (failure.code === "interrupted" ? BACKUP_TEXTS.scanStopped : readText(failure.read));

export function restoreText(failure: RestoreFailure): string {
  if (failure.code === "read-failed") return readText(failure.read);
  return withCode(BACKUP_TEXTS.restore[failure.code], "errno" in failure ? failure.errno : undefined);
}

/** `A`, `A and B`, `A, B and C`. */
function joinNames(names: readonly string[]): string {
  const last = names.at(-1);
  return names.length < 2 || last === undefined ? names.join("") : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The disclaimer as two sentences: what else the backup holds, and what can be restored. None when no store with files lacks restore rules. */
export function disclaimerSentences(held: readonly string[], restorable: readonly string[]): string[] {
  if (held.length === 0) return [];
  const holds = BACKUP_TEXTS.disclaimer.holds(joinNames(held));
  return restorable.length === 0 ? [holds] : [holds, BACKUP_TEXTS.disclaimer.only(joinNames(restorable))];
}

/** The disclaimer as the one line a command prints, or no line. */
export function disclaimerLines(held: readonly string[], restorable: readonly string[]): string[] {
  const sentences = disclaimerSentences(held, restorable);
  return sentences.length === 0 ? [] : [sentences.join(" ")];
}

/** The stores a new backup's disclaimer names: those with files and no restore rules, and those that can be restored (`restorable`, their labels). */
function createdStores(summary: BackupSummary, restorable: readonly string[]): { held: string[]; restorable: string[] } {
  return {
    held: summary.sources.filter((source) => !restorable.includes(source.label) && source.files > 0).map((source) => source.label),
    restorable: summary.sources.filter((source) => restorable.includes(source.label)).map((source) => source.label),
  };
}

/** The disclaimer of a new backup as sentences, for the Create page. None when every store with files can be restored. */
export function createdSentences(summary: BackupSummary, restorable: readonly string[]): string[] {
  const stores = createdStores(summary, restorable);
  return disclaimerSentences(stores.held, stores.restorable);
}

/** What `backup create` prints: a line per store, the line with the file's size and name (`name`, made safe by the caller), and the disclaimer as one line. */
export function createdLines(summary: BackupSummary, name: string, restorable: readonly string[]): string[] {
  const stores = createdStores(summary, restorable);
  return [...summary.sources.map(sourceLine), BACKUP_TEXTS.written(formatSize(summary.archiveBytes), name), ...disclaimerLines(stores.held, stores.restorable)];
}

/** The labels of the stores of a scan that have files and cannot be restored. */
const heldLabels = (scan: BackupScan): string[] => scan.notRestorable.filter((source) => source.files > 0).map((source) => source.label);

/** The lines of a scan before its disclaimer: none restorable, and the count with no readable folder. */
function projectNotes(scan: BackupScan): string[] {
  const lines: string[] = scan.projects.length === 0 ? [BACKUP_TEXTS.list.none] : [];
  if (scan.noFolder > 0) lines.push(BACKUP_TEXTS.list.noFolder(scan.noFolder));
  return lines;
}

/**
 * The Restore area's status line for a scan: what can be restored and which other stores have files in the backup, then how many projects have no
 * readable folder. Empty when there is nothing to say.
 */
export function scanStatus(scan: BackupScan): string {
  const held = heldLabels(scan);
  const stores = held.length === 0 ? [] : scan.restorable.length === 0
    ? [BACKUP_TEXTS.status.none(held.join(", "))]
    : [BACKUP_TEXTS.status.only(joinNames(scan.restorable)), BACKUP_TEXTS.status.also(held.join(", "))];
  return [...stores, ...(scan.noFolder > 0 ? [BACKUP_TEXTS.status.noFolder(scan.noFolder)] : [])].join(" ");
}

/** What `backup list` prints: a line per project, then the notes and the disclaimer as one line. */
export function listLines(scan: BackupScan, safe: Safe): string[] {
  const projects = scan.projects.map((project) => BACKUP_TEXTS.list.project(safe(project.folder), project.sessions, formatSize(project.bytes)));
  return [...projects, ...projectNotes(scan), ...disclaimerLines(heldLabels(scan), scan.restorable)];
}

/** Where a project went: its folder, or its folder `as` the new one. */
export const restoredWhere = (folder: string, target: string, safe: Safe): string => (target === folder ? safe(folder) : BACKUP_TEXTS.restore.moved(safe(folder), safe(target)));

export function projectLine(project: ProjectRestore, safe: Safe): string {
  const skipped = project.skipped > 0 ? BACKUP_TEXTS.restore.skipped(project.skipped) : "";
  return `${BACKUP_TEXTS.restore.project(restoredWhere(project.folder, project.target, safe), project.files, formatSize(project.bytes), project.existing)}${skipped}`;
}

/** The total line of a restore, and why files were skipped when some were. */
export function totalLines(summary: RestoreSummary): string[] {
  const skipped = summary.skipped > 0 ? BACKUP_TEXTS.restore.skipped(summary.skipped) : "";
  const why = summary.skipped > 0 ? [BACKUP_TEXTS.restore.skippedWhy] : [];
  return [`${BACKUP_TEXTS.restore.total(summary.files, formatSize(summary.bytes), summary.existing)}${skipped}`, ...why];
}

/** What `backup restore` prints: a line per project, the total, and why files were skipped. */
export function restoreLines(summary: RestoreSummary, safe: Safe): string[] {
  return [...summary.projects.map((project) => projectLine(project, safe)), ...totalLines(summary)];
}
