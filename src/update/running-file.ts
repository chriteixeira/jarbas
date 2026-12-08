import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * The real path of this module's file, which lies wherever Jarbas's code was installed (links resolved, as pnpm's are), or the path as it is
 * when it cannot be resolved. Only `updateCommand` reads it: it is never shown, stored, or logged.
 */
export async function runningFile(): Promise<string> {
  const file = fileURLToPath(import.meta.url);
  try {
    return await fs.realpath(file);
  } catch {
    return file;
  }
}
