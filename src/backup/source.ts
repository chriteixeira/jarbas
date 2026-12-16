/**
 * Which top-level entries of a source root a backup takes. `only` takes the exact names and the names that start with one of the
 * prefixes; `all-except` takes every name but the listed ones. Below a taken folder everything is taken.
 */
type EntryRule =
  | { take: "only"; names: readonly string[]; prefixes?: readonly string[] }
  | { take: "all-except"; names: readonly string[] };

/** What a provider (or Jarbas itself) declares for the backup: a label for the summary, the root folder, and which entries of it to take. */
export interface SourceRules {
  label: string;
  /** Absolute, built from the injected home. */
  root: string;
  entries: EntryRule;
}

/** One folder the backup copies from, with the id its files carry in the archive. */
export interface BackupSource extends SourceRules {
  id: string;
}

/** Whether the rule takes the top-level entry `name`. */
export function takesEntry(rule: EntryRule, name: string): boolean {
  if (rule.take === "all-except") return !rule.names.includes(name);
  return rule.names.includes(name) || (rule.prefixes ?? []).some((prefix) => name.startsWith(prefix));
}
