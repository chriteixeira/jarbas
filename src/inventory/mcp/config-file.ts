import fs from "node:fs/promises";
import { constants } from "node:fs";
import { isMissing } from "../../storage/errors.js";

/** What reading one config file came to. `missing` is a file that does not exist; every other failure is `unreadable`. */
export type FileRead = { state: "text"; text: string } | { state: "missing" } | { state: "unreadable" };

/** Reads one file for the MCP servers screen: the path and the most bytes it may have. Never rejects, never carries an error. */
export type ReadConfigFile = (file: string, maxBytes: number) => Promise<FileRead>;

const UNREADABLE: FileRead = { state: "unreadable" };

/**
 * Reads a config file read-only. The path is followed through symlinks (a symlinked dotfile is normal), and only
 * a regular file is read: a directory, a pipe, a device, a file larger than `maxBytes`, and a file that changed size while it was read
 * are `unreadable`, and so is text that is not valid UTF-8. The file is opened without blocking, so a pipe cannot hold Jarbas. Whatever goes wrong is one of the
 * three fixed states: the system error, which can name the path, is never kept.
 */
export const readConfigFile: ReadConfigFile = async (file, maxBytes) => {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(file, constants.O_RDONLY | constants.O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxBytes) return UNREADABLE;
    // One byte more than the file's size, and never more than the cap plus one: a read that comes back longer than either means the file
    // grew since the stat, and the text may be cut short of what is there now, so it is not used (a half-read list would look complete).
    const buffer = Buffer.alloc(Math.min(maxBytes, info.size) + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > maxBytes || length > info.size) return UNREADABLE;
    return { state: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)) };
  } catch (error) {
    return isMissing(error) ? { state: "missing" } : UNREADABLE;
  } finally {
    await handle?.close().catch(() => undefined);
  }
};
