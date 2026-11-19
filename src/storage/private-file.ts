import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Shared file guarantees for the catalog and the config: private modes, an exclusive
 * lock file that is never stolen, atomic replace by rename, and refusal of symlinks.
 * `label` ("Catalog", "Config") only shapes error messages.
 */

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function unlinkIfPresent(file: string): Promise<void> {
  try { await fs.unlink(file); } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

async function assertRegularFileOrMissing(file: string, label: string): Promise<void> {
  try {
    if (!(await fs.lstat(file)).isFile()) throw new Error(`${label} target is not a regular file: ${file}`);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

/** Reads the file as text, or returns undefined when it does not exist. Never follows a symlink. */
export async function readPrivateFile(file: string, label: string): Promise<string | undefined> {
  await assertRegularFileOrMissing(file, label);
  let handle;
  try {
    handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
  try {
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

async function acquireLock(directory: string, lock: string, label: string): Promise<fs.FileHandle> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error(`${label} parent must be a directory, not a symlink`);
  try {
    return await fs.open(lock, "wx", 0o600);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      throw new Error(`${label} is locked: ${lock}. Retry after the writer finishes; stale locks require manual inspection.`);
    }
    throw error;
  }
}

export interface FileMutation<T> {
  result: T;
  /** New file content. Leave undefined to write nothing. */
  next?: string;
}

/**
 * Runs `change` on the current content under an exclusive lock and, when it returns
 * `next`, publishes it atomically. The data directory is created with mode 0700.
 */
export async function mutatePrivateFile<T>(
  file: string,
  label: string,
  change: (current: string | undefined) => FileMutation<T>,
): Promise<T> {
  const directory = path.dirname(file);
  const lock = `${file}.lock`;
  const lockHandle = await acquireLock(directory, lock, label);
  let temporary: string | undefined;
  try {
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
      try { await lockHandle.close(); } finally { await unlinkIfPresent(lock); }
    }
  }
}
