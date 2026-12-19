import { constants } from "node:fs";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { JARBAS_VERSION } from "../version.js";
import { errnoOf, writeArchive } from "./archive.js";
import { CONTENT_VERSION } from "./records.js";
import type { ArchiveEvent, Manifest, SourceTotals } from "./records.js";
import { DEFAULT_CHUNK_SIZE, DEFAULT_SCRYPT } from "./frame.js";
import type { ScryptParams } from "./frame.js";
import { walkSource } from "./walk.js";
import type { WalkEntry } from "./walk.js";
import type { BackupSource } from "./source.js";

/** One source's line of the summary. */
export interface SourceSummary {
  label: string;
  files: number;
  bytes: number;
  skipped: number;
}

export interface BackupSummary {
  sources: SourceSummary[];
  archiveBytes: number;
}

/** Why `create` wrote nothing. Fixed codes, plus the system error code for a failed read or write. */
export type CreateFailure =
  | { code: "exists" | "partial-exists" | "no-folder" | "inside-source" | "empty" | "interrupted" }
  | { code: "read-failed" | "write-failed"; errno?: string };

export type CreateResult = { ok: true; summary: BackupSummary } | { ok: false; failure: CreateFailure };

export interface CreateOptions {
  /** Absolute path of the backup file. */
  file: string;
  sources: readonly BackupSource[];
  home: string;
  password: string;
  now: () => Date;
  platform: string;
  scrypt?: ScryptParams;
  chunkSize?: number;
  signal?: AbortSignal;
}

/** Read size per data segment. */
export const READ_SIZE = 64 * 1024;
/** Errors that mean a file went away or cannot be opened as a plain file: it is left out and counted as skipped. */
const SKIP_ON_OPEN = new Set(["ENOENT", "ELOOP", "EACCES", "EPERM", "ENXIO", "EMLINK", "ENOTDIR"]);
/** A file system without hard links: the finished file is renamed into place instead. */
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"]);

const partialPath = (file: string): string => `${file}.partial`;

/** A read of a source file failed half way. Carried through the pipeline to tell it from a write failure. */
class SourceReadError extends Error {
  constructor(readonly errno: string | undefined) {
    super("source read failed");
    this.name = "SourceReadError";
  }
}

async function exists(file: string): Promise<boolean> {
  return fs.lstat(file).then(() => true, () => false);
}

async function realpathOrUndefined(file: string): Promise<string | undefined> {
  return fs.realpath(file).catch(() => undefined);
}

export const isWithin = (folder: string, root: string): boolean => folder === root || folder.startsWith(`${root}${path.sep}`);

async function outputFailure(file: string, sources: readonly BackupSource[]): Promise<CreateFailure | undefined> {
  if (await exists(file)) return { code: "exists" };
  if (await exists(partialPath(file))) return { code: "partial-exists" };
  const folder = await realpathOrUndefined(path.dirname(file));
  if (folder === undefined) return { code: "no-folder" };
  for (const source of sources) {
    const root = await realpathOrUndefined(source.root);
    if (root !== undefined && isWithin(folder, root)) return { code: "inside-source" };
  }
  return undefined;
}

async function hasFiles(sources: readonly BackupSource[]): Promise<boolean> {
  for (const source of sources) {
    for await (const entry of walkSource(source)) if (entry.kind === "file") return true;
  }
  return false;
}

/** The refusals that need no password: the output file and its folder, and whether there is anything to back up. */
export async function checkBackup(file: string, sources: readonly BackupSource[]): Promise<CreateFailure | undefined> {
  return (await outputFailure(file, sources)) ?? ((await hasFiles(sources)) ? undefined : { code: "empty" });
}

const toArchivePath = (relative: string): string => relative.split(path.sep).join("/");

/** The mode of a source root that is a real folder (not a link), for a restore to recreate it. */
async function rootMode(root: string): Promise<number | undefined> {
  const stat = await fs.lstat(root).catch(() => undefined);
  return stat?.isDirectory() ? stat.mode & 0o7777 : undefined;
}

async function manifestOf(options: CreateOptions): Promise<Manifest> {
  const sources = await Promise.all(options.sources.map(async (source) => ({
    id: source.id, label: source.label, root: toArchivePath(path.relative(options.home, source.root)), mode: await rootMode(source.root),
  })));
  return { format: CONTENT_VERSION, jarbasVersion: JARBAS_VERSION, createdAt: options.now().toISOString(), platform: options.platform, home: options.home, sources };
}

async function openSourceFile(absolute: string): Promise<FileHandle | undefined> {
  try {
    return await fs.open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (SKIP_ON_OPEN.has(errnoOf(error) ?? "")) return undefined;
    throw new SourceReadError(errnoOf(error));
  }
}

async function readChunk(handle: FileHandle): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(READ_SIZE);
  try {
    const { bytesRead } = await handle.read(buffer, 0, READ_SIZE, null);
    return buffer.subarray(0, bytesRead);
  } catch (error) {
    throw new SourceReadError(errnoOf(error));
  }
}

/** One file's events: what was read until the end of the file, then its real size and hash. */
async function* fileEvents(source: BackupSource, entry: Extract<WalkEntry, { kind: "file" }>, totals: SourceTotals): AsyncGenerator<ArchiveEvent> {
  const handle = await openSourceFile(entry.absolute);
  if (handle === undefined) {
    totals.skipped += 1;
    return;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      totals.skipped += 1;
      return;
    }
    yield { kind: "file", file: { source: source.id, path: entry.relative, mode: stat.mode & 0o7777, mtimeMs: stat.mtimeMs } };
    const hash = createHash("sha256");
    let size = 0;
    for (let data = await readChunk(handle); data.length > 0; data = await readChunk(handle)) {
      hash.update(data);
      size += data.length;
      yield { kind: "data", data };
    }
    totals.files += 1;
    totals.bytes += size;
    yield { kind: "file-end", size, sha256: hash.digest() };
  } finally {
    await handle.close();
  }
}

async function* backupEvents(options: CreateOptions, totals: SourceTotals[]): AsyncGenerator<ArchiveEvent> {
  yield { kind: "manifest", manifest: await manifestOf(options) };
  for (const [index, source] of options.sources.entries()) {
    const tally = totals[index];
    if (tally === undefined) continue;
    for await (const entry of walkSource(source)) {
      if (entry.kind === "skipped") tally.skipped += 1;
      else if (entry.kind === "folder") yield { kind: "folder", folder: { source: source.id, path: entry.relative, mode: entry.mode, mtimeMs: entry.mtimeMs } };
      else yield* fileEvents(source, entry, tally);
    }
  }
  yield {
    kind: "end",
    totals: { files: totals.reduce((sum, item) => sum + item.files, 0), bytes: totals.reduce((sum, item) => sum + item.bytes, 0), sources: totals },
  };
}

/** Moves the finished partial file to its name. A hard link cannot replace a file that appeared meanwhile; a rename is the fallback where links do not exist. */
async function finish(partial: string, file: string): Promise<CreateFailure | undefined> {
  try {
    await fs.link(partial, file);
  } catch (error) {
    const errno = errnoOf(error);
    if (errno === "EEXIST") return { code: "exists" };
    if (!NO_LINKS.has(errno ?? "")) return { code: "write-failed", errno };
    if (await exists(file)) return { code: "exists" };
    await fs.rename(partial, file);
    return undefined;
  }
  // The backup is in place under its name; a partial name that cannot be removed is left, not reported as a failure.
  await fs.unlink(partial).catch(() => undefined);
  return undefined;
}

function pipelineFailure(error: unknown, signal: AbortSignal | undefined): CreateFailure {
  if (signal?.aborted) return { code: "interrupted" };
  if (error instanceof SourceReadError) return { code: "read-failed", errno: error.errno };
  return { code: "write-failed", errno: errnoOf(error) };
}

/** Creates the partial file, never over an existing one, private whatever the umask. */
async function openPartial(partial: string): Promise<FileHandle | CreateFailure> {
  let handle: FileHandle;
  try {
    handle = await fs.open(partial, "wx", 0o600);
  } catch (error) {
    return errnoOf(error) === "EEXIST" ? { code: "partial-exists" } : { code: "write-failed", errno: errnoOf(error) };
  }
  try {
    await handle.chmod(0o600);
    return handle;
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.rm(partial, { force: true });
    return { code: "write-failed", errno: errnoOf(error) };
  }
}

/**
 * Writes the backup to `<file>.partial` (mode 0600) and moves it to `file` at the end. Nothing is left behind on a failure or an
 * interrupt: the partial file is removed.
 */
export async function createBackup(options: CreateOptions): Promise<CreateResult> {
  const refused = await checkBackup(options.file, options.sources);
  if (refused) return { ok: false, failure: refused };
  const partial = partialPath(options.file);
  const handle = await openPartial(partial);
  if (!("fd" in handle)) return { ok: false, failure: handle };
  const totals: SourceTotals[] = options.sources.map((source) => ({ id: source.id, files: 0, bytes: 0, skipped: 0 }));
  const failure = await writeAll(options, handle, totals);
  if (failure) {
    await fs.rm(partial, { force: true });
    return { ok: false, failure };
  }
  return { ok: true, summary: { sources: summaryOf(options.sources, totals), archiveBytes: (await fs.stat(options.file)).size } };
}

async function writeAll(options: CreateOptions, handle: FileHandle, totals: SourceTotals[]): Promise<CreateFailure | undefined> {
  try {
    const out = fsSync.createWriteStream(partialPath(options.file), { fd: handle, flush: true });
    await writeArchive(backupEvents(options, totals), out, {
      password: options.password, scrypt: options.scrypt ?? DEFAULT_SCRYPT, chunkSize: options.chunkSize ?? DEFAULT_CHUNK_SIZE, signal: options.signal,
    });
  } catch (error) {
    await handle.close().catch(() => undefined);
    return pipelineFailure(error, options.signal);
  }
  if (totals.every((item) => item.files === 0)) return { code: "empty" };
  try {
    return await finish(partialPath(options.file), options.file);
  } catch (error) {
    return { code: "write-failed", errno: errnoOf(error) };
  }
}

function summaryOf(sources: readonly BackupSource[], totals: SourceTotals[]): SourceSummary[] {
  return sources.map((source, index) => ({ label: source.label, files: totals[index]?.files ?? 0, bytes: totals[index]?.bytes ?? 0, skipped: totals[index]?.skipped ?? 0 }));
}
