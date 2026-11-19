import fs from "node:fs/promises";
import path from "node:path";

/** The real path when the directory exists, otherwise the path exactly as given. */
export async function canonicalIfExists(directory: string): Promise<string> {
  try {
    return await fs.realpath(directory);
  } catch {
    return directory;
  }
}

/** True when `candidate` equals `root` or lies inside it. Both must be absolute. */
export function isInside(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  const escapes = relative === ".." || relative.startsWith(`..${path.sep}`);
  return !escapes && !path.isAbsolute(relative);
}
