import path from "node:path";
import { z } from "zod";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";
import { isRelease } from "./latest.js";

/** The name of the update file, which lies next to the config file. */
export const UPDATE_FILE_NAME = "update.json";

/**
 * What the update file holds, and nothing else: when the registry was last asked (also a try that failed, so an offline visit does not ask
 * again for an hour), and the version of the last answer, absent when there has been none.
 */
const cacheSchema = z.object({
  checkedAt: z.iso.datetime(),
  version: z.string().refine(isRelease, "version must be a release").optional(),
}).strict();

export type UpdateCache = z.infer<typeof cacheSchema>;

/** The update file for a config file: `update.json` in the same folder, so it follows `--config`. */
export function updateFileFor(configFile: string): string {
  return path.join(path.dirname(configFile), UPDATE_FILE_NAME);
}

/** The stored result, or undefined when there is none or it cannot be used (unreadable, a link, not JSON, any other shape). Never throws. */
export async function readUpdateCache(file: string): Promise<UpdateCache | undefined> {
  try {
    const text = await readPrivateFile(file, "Update file");
    if (text === undefined) return undefined;
    const parsed = cacheSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Stores `cache` atomically under the lock, as a private file. `managedDirectory` is the default data folder only (see `mutatePrivateFile`).
 * A failure is dropped: the next start asks again. Never throws.
 */
export async function writeUpdateCache(file: string, cache: UpdateCache, managedDirectory?: string): Promise<void> {
  try {
    const next = `${JSON.stringify(cacheSchema.parse(cache), null, 2)}\n`;
    await mutatePrivateFile(file, "Update file", () => ({ result: undefined, next }), { managedDirectory });
  } catch {
    // Dropped on purpose: a cache that cannot be written only means one more request on a later check.
  }
}
