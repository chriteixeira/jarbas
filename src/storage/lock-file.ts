import { constants } from "node:fs";
import fs from "node:fs/promises";
import { uptime } from "node:os";
import { z } from "zod";
import { errorCode } from "./errors.js";

/**
 * The lock file next to a data file. It records `{ pid, createdAt }` of its owner. A lock is taken only
 * with an exclusive create. An existing one is removed only when it is abandoned, and only by one
 * process at a time (the breaker file `<lock>.break`). The owner removes its own lock only when the file
 * still holds its own record. Nothing here follows a symlink or opens a file that is not a regular file.
 */

/** The time and the machine's uptime, in milliseconds and seconds. Injected in tests. */
export interface LockClock {
  now(): number;
  uptime(): number;
}

export const REAL_CLOCK: LockClock = { now: () => Date.now(), uptime };

/** A lock with no readable owner is abandoned only after this long. Writes take milliseconds. */
export const UNREADABLE_LOCK_STALE_MS = 30_000;
/** A breaker file older than this is left over from a crashed breaker and may be removed. */
export const BREAKER_STALE_MS = 10_000;
/** A lock created earlier than boot time minus this belongs to a process of an earlier run, whose PID may have been reused. */
export const BOOT_MARGIN_MS = 10_000;
/** A lock file holds a few dozen bytes. Anything past this is not read. */
const LOCK_READ_BYTES = 1024;

const lockOwnerSchema = z.object({ pid: z.int().positive(), createdAt: z.string() });
type LockOwner = z.infer<typeof lockOwnerSchema>;

export async function unlinkIfPresent(file: string): Promise<void> {
  try { await fs.unlink(file); } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
}

/** False only when the system says no such process exists. EPERM means it exists but belongs to someone else. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) !== "ESRCH";
  }
}

function parseOwner(text: string): LockOwner | undefined {
  try {
    const owner = lockOwnerSchema.safeParse(JSON.parse(text));
    return owner.success ? owner.data : undefined;
  } catch {
    return undefined;
  }
}

function createdBeforeBoot(owner: LockOwner, clock: LockClock): boolean {
  const created = Date.parse(owner.createdAt);
  return !Number.isNaN(created) && created < clock.now() - clock.uptime() * 1000 - BOOT_MARGIN_MS;
}

/**
 * Whether a lock file's content and age say it was abandoned. With a readable owner: abandoned when
 * the lock was created before the machine booted (the PID may belong to someone else now) or when that
 * process is gone; a live process from this boot never loses its lock, whatever the age. Without a
 * readable owner (an empty file from an older version, a crash between creating and writing, garbage)
 * only age counts.
 */
function isAbandoned(text: string, modifiedMs: number, clock: LockClock): boolean {
  const owner = parseOwner(text);
  if (owner) return createdBeforeBoot(owner, clock) || !isProcessAlive(owner.pid);
  return clock.now() - modifiedMs > UNREADABLE_LOCK_STALE_MS;
}

type LockRead = { text: string; modifiedMs: number } | "gone" | "unreadable";

/**
 * Reads the start of a lock. "gone" when it does not exist, "unreadable" when it is anything but a
 * regular file (a symlink, a directory, a FIFO, a socket): such a file is never opened, because opening
 * a FIFO can block for ever. The open also refuses symlinks and does not block, for a file swapped in meanwhile.
 */
async function readLock(lock: string): Promise<LockRead> {
  try {
    if (!(await fs.lstat(lock)).isFile()) return "unreadable";
  } catch (error) {
    return errorCode(error) === "ENOENT" ? "gone" : "unreadable";
  }
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(lock, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    return errorCode(error) === "ENOENT" ? "gone" : "unreadable";
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return "unreadable";
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(LOCK_READ_BYTES), 0, LOCK_READ_BYTES, 0);
    return { text: buffer.subarray(0, bytesRead).toString("utf8"), modifiedMs: stat.mtimeMs };
  } finally {
    await handle.close();
  }
}

/** Takes the breaker file, or says no: it is held by someone else, is not a regular file, or is not old enough to remove. */
async function takeBreaker(breaker: string, clock: LockClock): Promise<fs.FileHandle | undefined> {
  try {
    return await fs.open(breaker, "wx", 0o600);
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
  }
  try {
    const stat = await fs.lstat(breaker);
    if (!stat.isFile() || clock.now() - stat.mtimeMs <= BREAKER_STALE_MS) return undefined;
    await unlinkIfPresent(breaker);
    return await fs.open(breaker, "wx", 0o600); // One retry only.
  } catch (error) {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "EEXIST") return undefined;
    throw error;
  }
}

/**
 * Removes the lock when it is abandoned and says whether a new attempt makes sense (also when the lock
 * vanished). Only the holder of the breaker file does it, and it reads the lock again under the breaker,
 * so a lock that a live writer put in place meanwhile is never removed: nobody else can remove a lock
 * while the breaker is held, and an abandoned lock has no live owner to release it. What remains open: a
 * breaker abandoned by a crash is removed after `BREAKER_STALE_MS`, and two processes can then race for it.
 */
async function removeAbandonedLock(lock: string, clock: LockClock): Promise<boolean> {
  const breaker = `${lock}.break`;
  const held = await takeBreaker(breaker, clock);
  if (!held) return false;
  try {
    const found = await readLock(lock);
    if (found === "gone") return true;
    if (found === "unreadable" || !isAbandoned(found.text, found.modifiedMs, clock)) return false;
    await unlinkIfPresent(lock);
    return true;
  } finally {
    try { await held.close(); } finally { await unlinkIfPresent(breaker); }
  }
}

/** Creates the lock exclusively and writes the owner record into it. Returns the record. */
async function createLock(lock: string, clock: LockClock): Promise<{ handle: fs.FileHandle; record: string }> {
  const handle = await fs.open(lock, "wx", 0o600);
  const record = JSON.stringify({ pid: process.pid, createdAt: new Date(clock.now()).toISOString() });
  try {
    await handle.writeFile(record, "utf8");
  } catch (error) {
    await handle.close();
    await unlinkIfPresent(lock);
    throw error;
  }
  return { handle, record };
}

/** A lock that is held, or cannot be judged. Its message carries the lock file's path, so it is for stderr, never for the TUI's status line. */
export class LockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LockedError";
  }
}

export interface HeldLock {
  /** Closes the lock file and removes it, but only when it still holds this holder's own record. */
  release(): Promise<void>;
}

/**
 * Takes the lock. When it exists, an abandoned one is removed (see `removeAbandonedLock`) and the creation
 * is tried exactly once more. A lock held by a live process, one that cannot be judged, or a breaker held
 * by another process fails with the "locked" error.
 */
export async function acquireLock(lock: string, label: string, clock: LockClock = REAL_CLOCK): Promise<HeldLock> {
  const locked = new LockedError(`${label} is locked: ${lock}. Retry in a moment; if no Mirante is running, delete that file.`);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { handle, record } = await createLock(lock, clock);
      return {
        release: async () => {
          try { await handle.close(); } finally {
            const found = await readLock(lock);
            if (found !== "gone" && found !== "unreadable" && found.text === record) await unlinkIfPresent(lock);
          }
        },
      };
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
    }
    if (attempt === 1 || !(await removeAbandonedLock(lock, clock))) throw locked;
  }
  throw locked;
}
