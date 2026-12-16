import fs from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import { checkBackup, createBackup } from "../backup/create.js";
import type { BackupSummary, CreateFailure, SourceSummary } from "../backup/create.js";
import { verifyBackup } from "../backup/verify.js";
import type { ReadFailure } from "../backup/archive.js";
import { jarbasBackupSource } from "../backup/jarbas-source.js";
import type { BackupSource } from "../backup/source.js";
import { providerBackupSources } from "../providers/backup.js";
import { terminalSafe } from "./context.js";
import type { CliContext } from "./context.js";

/** The shortest password `backup` accepts, in characters. */
const MIN_PASSWORD_LENGTH = 8;
/** How much of a password file is read: the password is its first line. */
const PASSWORD_FILE_READ = 4096;

const errnoSuffix = (errno: string | undefined): string => (errno === undefined ? "" : ` (${errno})`);

/**
 * Every text `jarbas backup` prints. Counts, sizes, the backup file's name, and system error codes only: never a session path, a
 * folder name from a store, a title, or file contents.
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
  const controller = new AbortController();
  const release = context.onInterrupt(() => { controller.abort(); });
  try {
    const result = await createBackup({
      file, sources, home: context.home, password, now: context.deps.now ?? (() => new Date()), platform: context.platform,
      scrypt: context.deps.backupScrypt, chunkSize: context.deps.backupChunkSize, signal: controller.signal,
    });
    if (!result.ok) throw new Error(createText(result.failure));
    context.write(summaryLines(result.summary, BACKUP_TEXTS.written(formatSize(result.summary.archiveBytes), terminalSafe(path.basename(file)))));
  } finally {
    release();
  }
}

async function verify(context: CliContext, input: string, opts: PasswordOptions): Promise<void> {
  const file = path.resolve(context.cwd, input);
  const password = await existingPassword(context, opts);
  const result = await verifyBackup(file, password);
  if (!result.ok) throw new Error(readText(result.failure));
  context.write(summaryLines(result.summary, BACKUP_TEXTS.verified(formatSize(result.summary.archiveBytes), terminalSafe(path.basename(file)))));
}

export function registerBackup(program: Command, context: CliContext): void {
  const backup = program.command("backup")
    .description("Experimental: copy the session folders of the coding agent CLIs, and Jarbas's catalog and config, into one file encrypted with your password. A lost password cannot be recovered. Restore is not built yet.");

  backup.command("create").description("Write a new backup file. Close the CLIs first. Never credentials.")
    .argument("<file>", "the backup file to write; it must not exist, and not inside a folder that is backed up")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: PasswordOptions) => { await create(context, file, opts); }));

  backup.command("verify").description("Read a whole backup file and check every part and every file.")
    .argument("<file>", "the backup file to check")
    .option("--password-file <path>", "read the password from the first line of this file instead of asking")
    .action(context.action(async (file: string, opts: PasswordOptions) => { await verify(context, file, opts); }));
}
