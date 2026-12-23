import path from "node:path";
import { byCodeUnit } from "../text.js";
import type { FolderEntry, ListFolder } from "./folder-names.js";

/** How far the search goes: folder levels below home (a folder directly in home is level 1), folders listed, and folders kept per name. */
interface FindLimits {
  depth: number;
  visits: number;
  matches: number;
}

export const FIND_LIMITS: FindLimits = { depth: 4, visits: 20_000, matches: 20 };

/**
 * Names the search never lists or matches, at any level. macOS asks for permission before an app reads several of them (Desktop, Documents,
 * Downloads, the media folders), and the others hold no projects. Hidden names (a leading `.`) are skipped too.
 */
export const FIND_SKIPPED: ReadonlySet<string> = new Set([
  "Library", "node_modules", "Desktop", "Documents", "Downloads", "Pictures", "Music", "Movies", "Applications", "Public",
]);

/** For each wanted name that was found, the absolute folders with that exact name, shallow ones first. */
export type FoundFolders = ReadonlyMap<string, readonly string[]>;

interface FindOptions {
  home: string;
  /** The folder names wanted: the last segment of each project folder that is not on this machine. */
  names: readonly string[];
  signal: AbortSignal;
  list: ListFolder;
  limits?: FindLimits;
}

/** A folder the walk may list or match: a real folder (never a link), not hidden, not skipped. */
const walkable = (entry: FolderEntry): boolean => entry.folder && !entry.name.startsWith(".") && !FIND_SKIPPED.has(entry.name);

/** A name a folder can have: not empty, not `.` or `..`. */
const usableName = (name: string): boolean => name !== "" && name !== "." && name !== "..";

/**
 * The folders under `home` named like the wanted ones, by folder names only (nothing is opened, stored, or logged). Breadth first, so the caps keep the
 * shallow folders: at most `depth` levels, `visits` folders listed, and `matches` folders per name; a cap reached ends the search with what it found.
 * Links are never followed, and nothing below a folder that holds a `.git` entry is listed (it is a project; its own name still matches). Home itself
 * is listed even when it holds one. A folder that cannot be listed is passed over. The signal is checked before every listing, and an aborted search
 * found nothing (an empty result). Never throws.
 */
export async function findFolders({ home, names, signal, list, limits = FIND_LIMITS }: FindOptions): Promise<FoundFolders> {
  const wanted = new Set(names.filter(usableName));
  const found = new Map<string, string[]>();
  const queue: { folder: string; level: number }[] = [{ folder: home, level: 0 }];
  const full = (): boolean => [...wanted].every((name) => (found.get(name)?.length ?? 0) >= limits.matches);
  for (let next = 0; next < queue.length && next < limits.visits && wanted.size > 0 && !full(); next += 1) {
    const item = queue[next];
    if (signal.aborted || item === undefined) return new Map();
    const { folder, level } = item;
    const entries = await list(folder);
    if (entries === undefined || (level > 0 && entries.some((entry) => entry.name === ".git"))) continue;
    for (const entry of [...entries].filter(walkable).sort((a, b) => byCodeUnit(a.name, b.name))) {
      const child = path.join(folder, entry.name);
      const matches = found.get(entry.name) ?? [];
      if (wanted.has(entry.name) && matches.length < limits.matches) found.set(entry.name, [...matches, child]);
      if (level + 1 < limits.depth && queue.length < limits.visits) queue.push({ folder: child, level: level + 1 });
    }
  }
  return signal.aborted ? new Map() : found;
}

/** The names of the real folders in `parent`, in code unit order; none when it cannot be listed. For the folder completion of the Restore area. */
export async function folderNamesIn(list: ListFolder, parent: string): Promise<string[]> {
  return ((await list(parent)) ?? []).filter((entry) => entry.folder).map((entry) => entry.name).sort(byCodeUnit);
}
