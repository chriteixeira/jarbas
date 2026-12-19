import fs from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { checkBackup, createBackup } from "../backup/create.js";
import type { BackupSummary, CreateFailure, SourceSummary } from "../backup/create.js";
import { verifyBackup } from "../backup/verify.js";
import type { ReadFailure } from "../backup/archive.js";
import { jarbasBackupSource } from "../backup/jarbas-source.js";
import type { BackupSource } from "../backup/source.js";
import { scanBackup } from "../backup/scan.js";
import type { BackupProject, BackupScan, ScanFailure } from "../backup/scan.js";
import { dropTrailingSlash, restoreBackup } from "../backup/restore.js";
import type { ProjectRestore, RestoreFailure, RestoreSummary } from "../backup/restore.js";
import { isFolder } from "../backup/restore-files.js";
import { providerBackupSources } from "../providers/backup.js";
import { providerRestoreSources } from "../providers/restore.js";
import { terminalSafe } from "./context.js";
import type { CliContext } from "./context.js";

/** The shortest password `backup` accepts, in characters. */
const MIN_PASSWORD_LENGTH = 8;
/** How much of a password file is read: the password is its first line. */
const PASSWORD_FILE_READ = 4096;

const errnoSuffix = (errno: string | undefined): string => (errno === undefined ? "" : ` (${errno})`);

/** `1 file`, `2 files`. */
const counted = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

/**
 * Every text `jarbas backup` prints. Counts, sizes, the backup file's name, and system error codes only: never a session id, a
 * file or folder name from a store, a title, or file contents. `list` and `restore` also print project folders, through
 * `terminalSafe`.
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
  written: (size: string, name: string) => `Backup written: ${size}, ${name}`,
  verified: (size: string, name: string) => `Backup verified, every file checks: ${size}, ${name}`,
  scanStopped: "Stopped. Nothing was restored.",
  list: {
    project: (folder: string, sessions: number, size: string) => `${folder}: ${counted(sessions, "session")}, ${size}`,
    noFolder: (projects: number) => `${counted(projects, "project")} with no readable folder, cannot be restored.`,
    notRestorable: (line: string) => `${line}, cannot be restored yet`,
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

function sourceLine(source: SourceSummary): string {
  const files = source.files === 0 ? "no files" : `${source.files} ${source.files === 1 ? "file" : "files"}, ${formatSize(source.bytes)}`;
  return `${source.label}: ${files}${source.skipped > 0 ? `, ${source.skipped} skipped` : ""}`;
}

function summaryLines(summary: BackupSummary, last: string): string {
  return `${[...summary.sources.map(sourceLine), last].join("\n")}\n`;
}

/** Every folder `backup` copies from: each provider's, then Jarbas's own. */
function backupSources(home: string): BackupSource[] {
  return [...providerBackupSources(home), jarbasBackupSource(home)];
}

/** The first line of the password file, its line ending dropped. Any failure is one fixed text, never the path. */
async function readPasswordFile(file: string): Promise<string> {
  try {
    const handle = await fs.open(file, "r");
    try {
      const buffer = Buffer.alloc(PASSWORD_FILE_READ);
      const { bytesRead } = await handle.read(buffer, 0, PASSWORD_FILE_READ, 0);
      return (buffer.subarray(0, bytesRead).toString("utf8").split("\n")[0] ?? "").replace(/\r$/, "");
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw new Error(BACKUP_TEXTS.passwordFile, { cause: error });
  }
}

function longEnough(password: string): string {
  if ([...password].length < MIN_PASSWORD_LENGTH) throw new Error(BACKUP_TEXTS.tooShort);
  return password;
}

async function ask(context: CliContext, prompt: string): Promise<string> {
  const answer = await context.askPassword(prompt);
  if (answer.kind === "no-terminal") throw new Error(BACKUP_TEXTS.noTerminal);
  if (answer.kind === "cancelled") throw new Error(BACKUP_TEXTS.cancelled);
  return answer.value;
}

interface PasswordOptions {
  passwordFile?: string;
}

async function newPassword(context: CliContext, opts: PasswordOptions): Promise<string> {
  if (opts.passwordFile !== undefined) return longEnough(await readPasswordFile(path.resolve(context.cwd, opts.passwordFile)));
  const first = longEnough(await ask(context, BACKUP_TEXTS.askNew));
  if ((await ask(context, BACKUP_TEXTS.askAgain)) !== first) throw new Error(BACKUP_TEXTS.mismatch);
  return first;
}

async function existingPassword(context: CliContext, opts: PasswordOptions): Promise<string> {
  if (opts.passwordFile !== undefined) return longEnough(await readPasswordFile(path.resolve(context.cwd, opts.passwordFile)));
  return longEnough(await ask(context, BACKUP_TEXTS.askExisting));
}

/** A text of the table, with the system error code where the text has a place for it. */
const withCode = (text: string | ((code: string) => string), errno: string | undefined): string => (typeof text === "string" ? text : text(errnoSuffix(errno)));

const createText = (failure: CreateFailure): string => withCode(BACKUP_TEXTS.create[failure.code], "errno" in failure ? failure.errno : undefined);

const readText = (failure: ReadFailure): string => withCode(BACKUP_TEXTS.read[failure.code], failure.errno);

async function create(context: CliContext, input: string, opts: PasswordOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const sources = backupSources(context.home);
  const refused = await checkBackup(file, sources);
  if (refused) throw new Error(createText(refused));
  context.writeError(`${BACKUP_TEXTS.closeClis}\n`);
  const password = await newPassword(context, opts);
  await interruptible(context, async (signal) => {
    const result = await createBackup({
      file, sources, home: context.home, password, now: context.deps.now ?? (() => new Date()), platform: context.platform,
      scrypt: context.deps.backupScrypt, chunkSize: context.deps.backupChunkSize, signal,
    });
    if (!result.ok) throw new Error(createText(result.failure));
    context.write(summaryLines(result.summary, BACKUP_TEXTS.written(formatSize(result.summary.archiveBytes), terminalSafe(path.basename(file)))));
  });
}

async function verify(context: CliContext, input: string, opts: PasswordOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const password = await existingPassword(context, opts);
  const result = await verifyBackup(file, password);
  if (!result.ok) throw new Error(readText(result.failure));
  context.write(summaryLines(result.summary, BACKUP_TEXTS.verified(formatSize(result.summary.archiveBytes), terminalSafe(path.basename(file)))));
}

/** Runs `work` with a signal that Ctrl+C aborts, and releases the handler after. */
async function interruptible<T>(context: CliContext, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const release = context.onInterrupt(() => { controller.abort(); });
  try {
    return await work(controller.signal);
  } finally {
    release();
  }
}

const scanText = (failure: ScanFailure): string => (failure.code === "interrupted" ? BACKUP_TEXTS.scanStopped : readText(failure.read));

async function scanned(context: CliContext, file: string, password: string, signal: AbortSignal): Promise<BackupScan> {
  const result = await scanBackup({ file, password, sources: providerRestoreSources(context.home), signal });
  if (!result.ok) throw new Error(scanText(result.failure));
  return result.scan;
}

function listLines(scan: BackupScan): string {
  const lines = scan.projects.map((project) => BACKUP_TEXTS.list.project(terminalSafe(project.folder), project.sessions, formatSize(project.bytes)));
  if (scan.projects.length === 0) lines.push(BACKUP_TEXTS.list.none);
  if (scan.noFolder > 0) lines.push(BACKUP_TEXTS.list.noFolder(scan.noFolder));
  lines.push(...scan.notRestorable.filter((source) => source.files > 0).map((source) => BACKUP_TEXTS.list.notRestorable(sourceLine(source))));
  return `${lines.join("\n")}\n`;
}

async function list(context: CliContext, input: string, opts: PasswordOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const password = await existingPassword(context, opts);
  const scan = await interruptible(context, (signal) => scanned(context, file, password, signal));
  context.write(listLines(scan));
}

interface RestoreOptions extends PasswordOptions {
  project: string[];
  as?: string;
}

/** A project folder as given, its trailing slashes dropped, and the folder to restore it into. */
interface Wanted {
  folder: string;
  target: string;
}

/** The projects named on the command line. Refuses before the password is asked: no project, `--as` with several, a missing folder. */
async function wantedProjects(context: CliContext, opts: RestoreOptions): Promise<Wanted[]> {
  const folders = [...new Set(opts.project.map(dropTrailingSlash))];
  if (folders.length === 0) throw new Error(BACKUP_TEXTS.restore.needsProject);
  if (opts.as !== undefined && folders.length !== 1) throw new Error(BACKUP_TEXTS.restore.asNeedsOne);
  const target = opts.as === undefined ? undefined : path.resolve(context.cwd, opts.as);
  const wanted = folders.map((folder) => ({ folder, target: target ?? folder }));
  for (const item of wanted) {
    // A relative folder can never match a project, and must not be looked up against the process's own folder.
    if (!path.isAbsolute(item.folder)) throw new Error(BACKUP_TEXTS.restore["unknown-project"]);
    if (!(await isFolder(item.target))) throw new Error(target === undefined ? BACKUP_TEXTS.restore.noFolder : BACKUP_TEXTS.restore.noAsFolder);
  }
  return wanted;
}

function selectionOf(scan: BackupScan, item: Wanted): { source: string; key: string; target: string } {
  const project: BackupProject | undefined = scan.projects.find((candidate) => candidate.folder === item.folder);
  if (project === undefined) throw new Error(BACKUP_TEXTS.restore["unknown-project"]);
  return { source: project.source, key: project.key, target: item.target };
}

function projectLine(project: ProjectRestore): string {
  const where = project.target === project.folder ? terminalSafe(project.folder) : BACKUP_TEXTS.restore.moved(terminalSafe(project.folder), terminalSafe(project.target));
  const skipped = project.skipped > 0 ? BACKUP_TEXTS.restore.skipped(project.skipped) : "";
  return `${BACKUP_TEXTS.restore.project(where, project.files, formatSize(project.bytes), project.existing)}${skipped}`;
}

function restoreLines(summary: RestoreSummary): string {
  const skipped = summary.skipped > 0 ? BACKUP_TEXTS.restore.skipped(summary.skipped) : "";
  const total = `${BACKUP_TEXTS.restore.total(summary.files, formatSize(summary.bytes), summary.existing)}${skipped}`;
  const why = summary.skipped > 0 ? [BACKUP_TEXTS.restore.skippedWhy] : [];
  return `${[...summary.projects.map(projectLine), total, ...why].join("\n")}\n`;
}

function restoreText(failure: RestoreFailure): string {
  if (failure.code === "read-failed") return readText(failure.read);
  return withCode(BACKUP_TEXTS.restore[failure.code], "errno" in failure ? failure.errno : undefined);
}

async function restore(context: CliContext, input: string, opts: RestoreOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const wanted = await wantedProjects(context, opts);
  const password = await existingPassword(context, opts);
  await interruptible(context, async (signal) => {
    const scan = await scanned(context, file, password, signal);
    const selections = wanted.map((item) => selectionOf(scan, item));
    const result = await restoreBackup({ file, password, scan, selections, sources: providerRestoreSources(context.home), signal });
    if (result.summary) context.write(restoreLines(result.summary));
    if (!result.ok) throw new Error(restoreText(result.failure));
  });
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

export function registerBackup(program: Command, context: CliContext): void {
  const backup = program.command("backup")
    .description("Experimental: copy the session folders of the coding agent CLIs, and Jarbas's catalog and config, into one file encrypted with your password. A lost password cannot be recovered. Restore puts back Claude Code projects you choose, writing only files that are not there.");

  backup.command("create").description("Write a new backup file. Close the CLIs first. Never credentials.")
    .argument("<file>", "the backup file to write; it must not exist, and not inside a folder that is backed up")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: PasswordOptions) => { await create(context, file, opts); }));

  backup.command("verify").description("Read a whole backup file and check every part and every file.")
    .argument("<file>", "the backup file to check")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: PasswordOptions) => { await verify(context, file, opts); }));

  backup.command("list").description("List the projects of a backup that restore can put back: folder, sessions, size.")
    .argument("<file>", "the backup file to read")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: PasswordOptions) => { await list(context, file, opts); }));

  backup.command("restore").description("Put back the sessions of the projects you name. Never changes or replaces a file that is there.")
    .argument("<file>", "the backup file to read")
    .option("--project <folder>", "the project folder as backup list prints it; repeat for more", collect, [])
    .option("--as <folder>", "restore the one --project for this folder instead (it moved, or it is gone)")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: RestoreOptions) => { await restore(context, file, opts); }));
}
