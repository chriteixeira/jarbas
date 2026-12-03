import fs from "node:fs/promises";
import { isMissing } from "../../storage/errors.js";
import type { ListOutcome, PathKind, SkillFiles } from "./skills-read.js";

/** A path that is not there, or has a file where a folder was expected: a folder that does not exist is no skills, not a failure. */
function isAbsent(error: unknown): boolean {
  return isMissing(error) || (typeof error === "object" && error !== null && "code" in error && error.code === "ENOTDIR");
}

/**
 * The real file access of the skills reader: `readdir` and `stat` or `lstat`, and nothing else. It has no function that opens or reads a file
 * (the `SkillFiles` type has none), so a skill file's content cannot be reached through it. Whatever goes wrong is one of the fixed states: the
 * system error, which can name the path, is never kept. The only module that touches the file system for skills; `test/setup.ts`
 * replaces it, and its own test loads the real one against a temporary folder.
 */
export const realSkillFiles: SkillFiles = {
  async list(dir): Promise<ListOutcome> {
    try {
      return { state: "names", names: await fs.readdir(dir) };
    } catch (error) {
      return isAbsent(error) ? { state: "missing" } : { state: "unreadable" };
    }
  },
  async kind(target, follow): Promise<PathKind> {
    try {
      const info = follow ? await fs.stat(target) : await fs.lstat(target);
      if (info.isDirectory()) return "dir";
      if (info.isFile()) return "file";
      return info.isSymbolicLink() ? "link" : "other";
    } catch (error) {
      return isAbsent(error) ? "missing" : "error";
    }
  },
};
