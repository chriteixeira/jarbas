import path from "node:path";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import { isInside } from "../../../storage/paths.js";
import { homeRelative } from "./detail-fields.js";
import { printable } from "../../../text.js";

/** What the Sessions box title says for a view of the whole machine. */
export const GLOBAL_LABEL = "all";

/**
 * Where the screen starts. `folder` is the scope folder, already resolved to its real path: the
 * invocation folder, or the `--path` folder. `mode` is how it was asked for: `here` (the default),
 * `path` (`--path`), or `global` (`--global`, which still keeps the invocation folder for the `s` key).
 */
export interface ScopeStart {
  folder: string;
  mode: "here" | "path" | "global";
}

/** The first view: global or scoped, and whether the screen has to say that it moved to the whole machine. */
interface StartingView {
  global: boolean;
  /**
   * True when the default scope was empty and the whole machine, which has sessions, is shown instead.
   * False when there is nothing to show anywhere: the empty state already says so.
   */
  fellBack: boolean;
}

/**
 * True when a session's project is `folder` or inside it. Only a whole folder name matches: `/a/proj-2`
 * is not inside `/a/proj`. Pure: nothing is resolved here, so the stored path is compared as it is
 * (the catalog stores real paths) and a relative path never matches.
 */
export function isInScope(projectPath: string, folder: string): boolean {
  return path.isAbsolute(projectPath) && path.isAbsolute(folder) && isInside(projectPath, folder);
}

/** True when some session of `entries`, other than a missing one, is in `folder`. Archived sessions count: they can be shown. */
export function hasSessionsIn(entries: readonly CatalogEntry[], folder: string): boolean {
  return entries.some((entry) => !entry.missing && isInScope(entry.projectPath, folder));
}

/** The view to start in. Only the default scope falls back to the whole machine, and only when it has nothing to show. */
export function startingView(entries: readonly CatalogEntry[], start: ScopeStart): StartingView {
  if (start.mode === "global") return { global: true, fellBack: false };
  const empty = start.mode === "here" && !hasSessionsIn(entries, start.folder);
  return { global: empty, fellBack: empty && entries.some((entry) => !entry.missing) };
}

/** The scope as the Sessions box title shows it: `all`, or the folder with the home directory as `~`. Printable, not yet cut. */
export function scopeLabel(folder: string, global: boolean, home: string): string {
  return global ? GLOBAL_LABEL : printable(homeRelative(folder, home));
}
