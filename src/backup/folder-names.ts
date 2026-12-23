import fs from "node:fs/promises";

/** One entry of a folder: its name, and whether it is a real folder (a link to a folder is not one). */
export interface FolderEntry {
  name: string;
  folder: boolean;
}

/** The entries of one folder, or undefined when it cannot be listed. Never throws. */
export type ListFolder = (folder: string) => Promise<readonly FolderEntry[] | undefined>;

/**
 * The one listing the folder search and the folder completion of the Restore area use. It reads names and entry types only (the types come with the
 * listing, as `lstat` gives them: a link is never followed), never a file. `test/setup.ts` replaces it, and its own test loads the real one against a
 * temporary folder.
 */
export const listFolder: ListFolder = async (folder) => {
  try {
    return (await fs.readdir(folder, { withFileTypes: true })).map((entry) => ({ name: entry.name, folder: entry.isDirectory() }));
  } catch {
    return undefined;
  }
};
