import fs from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { checkBackup, createBackup } from "../backup/create.js";
import type { BackupSummary, CreateFailure } from "../backup/create.js";
import { verifyBackup } from "../backup/verify.js";
import { jarbasBackupSource } from "../backup/jarbas-source.js";
import type { BackupSource } from "../backup/source.js";
import { scanBackup } from "../backup/scan.js";
import type { BackupProject, BackupScan } from "../backup/scan.js";
import { dropTrailingSlash, restoreBackup } from "../backup/restore.js";
import { BACKUP_TEXTS, disclaimerLines, formatSize, listLines, longEnoughPassword, readText, restoreLines, restoreText, scanText, sourceLine, withCode } from "../backup/texts.js";
import { isFolder } from "../backup/restore-files.js";
import { providerBackupSources } from "../providers/backup.js";
import { providerRestoreSources } from "../providers/restore.js";
import { terminalSafe } from "./context.js";
import type { CliContext } from "./context.js";

/** How much of a password file is read: the password is its first line. */
const PASSWORD_FILE_READ = 4096;

function summaryLines(summary: BackupSummary, ...last: string[]): string {
  return `${[...summary.sources.map(sourceLine), ...last].join("\n")}\n`;
}

/** Every folder `backup` copies from: each provider's, then Jarbas's own. */
function backupSources(home: string): BackupSource[] {
  return [...providerBackupSources(home), jarbasBackupSource(home)];
}

/** The disclaimer of a new backup: the stores that have files but no restore rules, and which can be restored. No line when every store with files can be. */
function disclaimerOf(sources: readonly BackupSource[], summary: BackupSummary, home: string): string[] {
  const restorable = new Set(providerRestoreSources(home).map((source) => source.id));
  const held = sources.filter((source, index) => !restorable.has(source.id) && (summary.sources[index]?.files ?? 0) > 0).map((source) => source.label);
  return disclaimerLines(held, sources.filter((source) => restorable.has(source.id)).map((source) => source.label));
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
  if (!longEnoughPassword(password)) throw new Error(BACKUP_TEXTS.tooShort);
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

const createText = (failure: CreateFailure): string => withCode(BACKUP_TEXTS.create[failure.code], "errno" in failure ? failure.errno : undefined);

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
    const written = BACKUP_TEXTS.written(formatSize(result.summary.archiveBytes), terminalSafe(path.basename(file)));
    context.write(summaryLines(result.summary, written, ...disclaimerOf(sources, result.summary, context.home)));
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

async function scanned(context: CliContext, file: string, password: string, signal: AbortSignal): Promise<BackupScan> {
  const result = await scanBackup({ file, password, sources: providerRestoreSources(context.home), signal });
  if (!result.ok) throw new Error(scanText(result.failure));
  return result.scan;
}

async function list(context: CliContext, input: string, opts: PasswordOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const password = await existingPassword(context, opts);
  const scan = await interruptible(context, (signal) => scanned(context, file, password, signal));
  context.write(`${listLines(scan, terminalSafe).join("\n")}\n`);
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

async function restore(context: CliContext, input: string, opts: RestoreOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const wanted = await wantedProjects(context, opts);
  const password = await existingPassword(context, opts);
  await interruptible(context, async (signal) => {
    const scan = await scanned(context, file, password, signal);
    const selections = wanted.map((item) => selectionOf(scan, item));
    const result = await restoreBackup({ file, password, scan, selections, sources: providerRestoreSources(context.home), signal });
    if (result.summary) context.write(`${restoreLines(result.summary, terminalSafe).join("\n")}\n`);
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
