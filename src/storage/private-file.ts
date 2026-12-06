import { constants } from "node:fs";
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isMissing } from "./errors.js";
import { REAL_CLOCK, acquireLock, unlinkIfPresent } from "./lock-file.js";
import type { LockClock } from "./lock-file.js";

/**
 * Shared file guarantees for the catalog and the config: private modes, an exclusive lock file (see
 * `lock-file.ts`: an abandoned lock is replaced, a live one never is), atomic replace by rename, and
 * refusal of symlinks. `label` ("Catalog", "Config") only shapes error messages. What this does not
 * guarantee: a write cut short by a crash can leave a temporary file, which a later write removes once
 * it is older than a minute, and a lock left by a crash is replaced only after its owner is judged gone.
 */

async function assertRegularFileOrMissing(file: string, label: string): Promise<void> {
  try {
    if (!(await fs.lstat(file)).isFile()) throw new Error(`${label} target is not a regular file: ${file}`);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

/**
 * Reads the file as text, or returns undefined when it does not exist. Never follows a symlink. The open
 * does not block and the opened file is checked again, so a FIFO (or anything but a regular file) swapped
 * in after the first check is refused instead of hanging the read.
 */
export async function readPrivateFile(file: string, label: string): Promise<string | undefined> {
  await assertRegularFileOrMissing(file, label);
  let handle;
  try {
    handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
  try {
    if (!(await handle.stat()).isFile()) throw new Error(`${label} target is not a regular file: ${file}`);
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

/** Makes the data directory private when it is the one Jarbas owns: the default one, owned by the user, with group or other bits. */
async function tightenManagedDirectory(directory: string, stat: Stats, managedDirectory: string | undefined): Promise<void> {
  if (managedDirectory === undefined || path.resolve(managedDirectory) !== path.resolve(directory)) return;
  const uid = process.getuid?.();
  if (uid === undefined || stat.uid !== uid || (stat.mode & 0o077) === 0) return;
  await fs.chmod(directory, 0o700);
}

async function prepareDirectory(directory: string, label: string, managedDirectory: string | undefined): Promise<void> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory()) throw new Error(`${label} parent must be a directory, not a symlink`);
  await tightenManagedDirectory(directory, stat, managedDirectory);
}

interface PrivateFileOptions {
  /**
   * The data directory that Jarbas itself owns (the default `~/.jarbas`). A write tightens it to 0700
   * when it is owned by the user and has group or other permission bits. Leave undefined for any
   * custom path: the directory of a custom file is never changed.
   */
  managedDirectory?: string;
  /** The time and the machine's uptime, for judging a lock and old temporary files. Defaults to the real ones; tests inject theirs. */
  clock?: LockClock;
}

/** A temporary file of this write that is older than this was left by a write that never finished. */
export const ABANDONED_TEMPORARY_MS = 60_000;

interface FileMutation<T> {
  result: T;
  /** New file content. Leave undefined to write nothing. */
  next?: string;
}

/**
 * Removes temporary files of this target (`.<name>.<uuid>.tmp`) that are older than a minute, left by a
 * write that was cut short. Runs under the lock, so no live write of this target owns one. Best effort:
 * a file that cannot be examined or removed is skipped.
 */
async function removeAbandonedTemporaries(file: string, clock: LockClock): Promise<void> {
  const directory = path.dirname(file);
  const pattern = new RegExp(`^\\.${path.basename(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.[0-9a-f-]{36}\\.tmp$`);
  let names: string[];
  try { names = await fs.readdir(directory); } catch { return; }
  for (const name of names.filter((item) => pattern.test(item))) {
    const candidate = path.join(directory, name);
    try {
      const stat = await fs.lstat(candidate);
      if (stat.isFile() && clock.now() - stat.mtimeMs > ABANDONED_TEMPORARY_MS) await unlinkIfPresent(candidate);
    } catch { /* Skipped: it may be gone already. */ }
  }
}

/**
 * Runs `change` on the current content under an exclusive lock and, when it returns
 * `next`, publishes it atomically. The data directory is created with mode 0700, and the default
 * one is tightened to 0700 (see `PrivateFileOptions`). Abandoned temporary files of the target are removed.
 */
export async function mutatePrivateFile<T>(
  file: string,
  label: string,
  change: (current: string | undefined) => FileMutation<T>,
  options: PrivateFileOptions = {},
): Promise<T> {
  const directory = path.dirname(file);
  const clock = options.clock ?? REAL_CLOCK;
  await prepareDirectory(directory, label, options.managedDirectory);
  const held = await acquireLock(`${file}.lock`, label, clock);
  let temporary: string | undefined;
  try {
    await removeAbandonedTemporaries(file, clock);
    const mutation = change(await readPrivateFile(file, label));
    if (mutation.next === undefined) return mutation.result;
    const candidate = path.join(directory, `.${path.basename(file)}.${randomUUID()}.tmp`);
    const handle = await fs.open(candidate, "wx", 0o600);
    temporary = candidate;
    try {
      await handle.writeFile(mutation.next, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await assertRegularFileOrMissing(file, label);
    await fs.rename(temporary, file);
    temporary = undefined;
    return mutation.result;
  } finally {
    try {
      if (temporary) await unlinkIfPresent(temporary);
    } finally {
      await held.release();
    }
  }
}
