import path from "node:path";
import { compareEntries, displayTitle } from "../../../catalog/catalog.js";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import { isInScope } from "./scope.js";

interface ViewOptions {
  /** Search text typed by the user. Empty means no search. */
  query: string;
  /** When false, archived sessions are hidden. */
  showArchived: boolean;
  /** The scope folder: only sessions whose project is it or inside it. Undefined means the whole machine. */
  folder?: string;
}

/**
 * The fields the search looks at. The stored provider name stands for the agent label shown (`Claude`, `Codex`, `OpenCode`):
 * each label is a part of its provider name (`claude-code`, `codex`, `opencode`) when case is ignored, so a field for the label would add nothing.
 * Never the full project path: only its last folder name.
 */
function searchFields(entry: CatalogEntry): string[] {
  return [displayTitle(entry), path.basename(entry.projectPath), entry.native?.gitBranch ?? "", entry.provider];
}

/**
 * Returns the entries the list shows, in the order it shows them. Missing entries are always hidden,
 * archived ones unless `showArchived` is set, and with a `folder` the ones outside it. A non-empty query keeps the entries where it appears,
 * ignoring case, in the display title, the project folder name, the branch, or the provider (`claude`, `codex`, and `opencode` find the sessions of that agent).
 * Sorted by last activity, newest first.
 */
export function visibleEntries(entries: CatalogEntry[], options: ViewOptions): CatalogEntry[] {
  const query = options.query.toLowerCase();
  return entries
    .filter((entry) => !entry.missing && (options.showArchived || !entry.archived))
    .filter((entry) => options.folder === undefined || isInScope(entry.projectPath, options.folder))
    .filter((entry) => query === "" || searchFields(entry).some((field) => field.toLowerCase().includes(query)))
    .sort(compareEntries);
}
