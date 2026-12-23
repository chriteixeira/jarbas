import { targetFolder } from "./restore-steps.js";

/** Where Tab completes a typed folder: the folder to list (absolute), and the part of the last name typed so far. */
interface CompletionPlace {
  parent: string;
  part: string;
}

/**
 * The folder Tab lists for a typed value: everything up to its last `/`, read as a target folder is (absolute, or from `~/`), and the name being typed
 * after it. Undefined when there is no `/` or the start is not a folder Jarbas takes, so nothing is listed.
 */
export function completionPlace(value: string, home: string): CompletionPlace | undefined {
  const cut = value.lastIndexOf("/");
  if (cut < 0) return undefined;
  const parent = targetFolder(value.slice(0, cut + 1), home);
  return parent === undefined ? undefined : { parent, part: value.slice(cut + 1) };
}

/** The longest start every name shares. */
function sharedStart(names: readonly string[]): string {
  const [first = "", ...rest] = names;
  let length = first.length;
  for (const name of rest) {
    while (length > 0 && !name.startsWith(first.slice(0, length))) length -= 1;
  }
  return first.slice(0, length);
}

/**
 * The typed value after Tab, given the names of the folders in its parent: the one folder that starts with the typed part, whole and with a `/` after
 * it, or the start that several share. Hidden folders count only when the typed part starts with `.`. What the user typed is kept as it is (`~/`
 * included); only the missing characters are added.
 */
export function completedFolder(value: string, part: string, names: readonly string[]): string {
  const matches = names.filter((name) => name.startsWith(part) && (part.startsWith(".") || !name.startsWith(".")));
  const [only] = matches;
  if (only !== undefined && matches.length === 1) return `${value}${only.slice(part.length)}/`;
  return `${value}${sharedStart(matches).slice(part.length)}`;
}
