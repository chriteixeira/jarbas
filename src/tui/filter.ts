import path from "node:path";
import { compareEntries, displayTitle } from "../catalog/catalog.js";
import type { CatalogEntry } from "../catalog/catalog.js";
import { agentLabel } from "./row.js";

export interface ViewOptions {
  /** Search text typed by the user. Empty means no search. */
  query: string;
  /** When false, archived sessions are hidden. */
  showArchived: boolean;
}

/** The fields the search looks at: the stored provider name and the agent label shown. Never the full project path: only its last folder name. */
function searchFields(entry: CatalogEntry): string[] {
  return [displayTitle(entry), path.basename(entry.projectPath), entry.native?.gitBranch ?? "", entry.provider, agentLabel(entry.provider)];
}

/**
 * Returns the entries the list shows, in the order it shows them. Missing entries are always hidden,
 * archived ones unless `showArchived` is set. A non-empty query keeps the entries where it appears,
 * ignoring case, in the display title, the project folder name, the branch, the provider, or the agent label (Claude, Codex).
 * Sorted by last activity, newest first.
 */
export function visibleEntries(entries: CatalogEntry[], options: ViewOptions): CatalogEntry[] {
  const query = options.query.toLowerCase();
  return entries
    .filter((entry) => !entry.missing && (options.showArchived || !entry.archived))
    .filter((entry) => query === "" || searchFields(entry).some((field) => field.toLowerCase().includes(query)))
    .sort(compareEntries);
}
