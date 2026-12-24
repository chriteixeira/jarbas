import path from "node:path";

/**
 * A typed path as an absolute one: `~` and `~/` start at home, an absolute path stays, and a relative one starts at `cwd` (when given). Undefined
 * when nothing was typed, or for a relative path with no `cwd`. Shared by the backup pages (the Restore and Create pages).
 */
export function typedPath(typed: string, home: string, cwd?: string): string | undefined {
  const text = typed.trim();
  if (text === "") return undefined;
  if (text === "~") return home;
  // `join` keeps `~//x` under home; `resolve` then drops a trailing slash (Tab leaves one), so a folder has one spelling.
  if (text.startsWith("~/")) return path.resolve(path.join(home, text.slice(2)));
  if (path.isAbsolute(text)) return path.resolve(text);
  return cwd === undefined ? undefined : path.resolve(cwd, text);
}
