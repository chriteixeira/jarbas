import { constants } from "node:fs";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { errnoOf } from "./archive.js";

/**
 * The file system side of a restore: folders made one level at a time without following a link, files written to a private
 * temporary name and linked into place only when they are complete. Nothing here replaces or changes a file or folder that exists.
 * A failure throws the system error, whose code alone the caller keeps.
 */

/** A folder created with no folder record of its own. */
const DEFAULT_FOLDER_MODE = 0o700;
/** Mode bits a restore sets: no set-id or sticky bits from an archive. */
const PERMISSIONS = 0o777;

/** The archived mode of a folder to create, with the owner always able to write into it. */
const folderMode = (mode: number | undefined): number => ((mode ?? DEFAULT_FOLDER_MODE) & PERMISSIONS) | 0o700;

/** Whether `folder` is an existing folder on disk (a link to one counts). Never throws. */
export async function isFolder(folder: string): Promise<boolean> {
  return fs.stat(folder).then((stat) => stat.isDirectory(), () => false);
}

/** Checks, and creates where missing, the folders from a store root down to a file's folder. */
export class FolderMaker {
  /** Folders already seen to be real folders. */
  private readonly checked = new Set<string>();

  /** `modes` holds the archived modes by path relative to the root; it may still grow while the archive streams. */
  constructor(private readonly root: string, private readonly modes: ReadonlyMap<string, number>, private readonly rootMode: number | undefined) {}

  /** True when every folder from the root to `relative` (with `/`) is a real folder. False when one is a link or not a folder. */
  async ensure(relative: string): Promise<boolean> {
    const segments = relative === "." || relative === "" ? [] : relative.split("/");
    for (let depth = 0; depth <= segments.length; depth += 1) {
      const absolute = path.join(this.root, ...segments.slice(0, depth));
      if (this.checked.has(absolute)) continue;
      const mode = depth === 0 ? this.rootMode : this.modes.get(segments.slice(0, depth).join("/"));
      if (!(await realFolder(absolute, mode))) return false;
      this.checked.add(absolute);
    }
    return true;
  }
}

async function ownStat(file: string): Promise<{ isDirectory(): boolean; isSymbolicLink(): boolean } | undefined> {
  try {
    return await fs.lstat(file);
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return undefined;
    throw error;
  }
}

/** True when `absolute` is a real folder, creating it when missing. Only a folder made here gets its mode (the umask may narrow it). */
async function realFolder(absolute: string, mode: number | undefined): Promise<boolean> {
  const stat = await ownStat(absolute);
  if (stat !== undefined) return stat.isDirectory();
  try {
    await fs.mkdir(absolute, { mode: folderMode(mode) });
  } catch (error) {
    if (errnoOf(error) === "EEXIST") return (await fs.lstat(absolute)).isDirectory();
    throw error;
  }
  await fs.chmod(absolute, folderMode(mode));
  return true;
}

/** What is at a destination path: nothing, a link, or something that is kept. */
export async function destinationState(file: string): Promise<"free" | "link" | "taken"> {
  const stat = await ownStat(file);
  if (stat === undefined) return "free";
  return stat.isSymbolicLink() ? "link" : "taken";
}

/** A new private temporary file beside the destination. Its name does not end like a transcript, so no CLI lists it. */
export async function openTemporary(folder: string): Promise<{ handle: FileHandle; file: string }> {
  const file = path.join(folder, `.jarbas-restore-${randomBytes(8).toString("hex")}.partial`);
  const handle = await fs.open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  return { handle, file };
}

/** Writes every part in full and returns the number of bytes written. */
export async function writeAll(handle: FileHandle, parts: readonly Buffer[]): Promise<number> {
  let written = 0;
  for (const part of parts) {
    for (let offset = 0; offset < part.length;) offset += (await handle.write(part, offset, part.length - offset)).bytesWritten;
    written += part.length;
  }
  return written;
}

/** Sets the archived mode and modification time on the finished temporary file, before it gets its name, and closes it. */
export async function finishTemporary(handle: FileHandle, mode: number, mtimeMs: number): Promise<void> {
  await handle.chmod(mode & PERMISSIONS);
  await handle.utimes(mtimeMs / 1000, mtimeMs / 1000);
  await handle.close();
}

/**
 * Gives the finished temporary file its name with a hard link, which never replaces what is there (a link included), then removes
 * the temporary name. No rename fallback as `create` has: a rename could replace a file that appeared meanwhile, so a file system
 * without hard links is a write failure.
 */
export async function placeFile(temporary: string, file: string): Promise<"placed" | "exists"> {
  try {
    await fs.link(temporary, file);
    return "placed";
  } catch (error) {
    if (errnoOf(error) === "EEXIST") return "exists";
    throw error;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}
