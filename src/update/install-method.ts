/** The update commands Home can show, by how Jarbas was installed. */
export const UPDATE_COMMANDS = { pnpm: "pnpm add -g jarbas@latest", npm: "npm install -g jarbas@latest" } as const;

export type UpdateCommand = (typeof UPDATE_COMMANDS)[keyof typeof UPDATE_COMMANDS];

/** True when `segments` holds `first` directly followed by `second`. */
function hasPair(segments: readonly string[], first: string, second: string): boolean {
  return segments.some((segment, index) => segment === first && segments[index + 1] === second);
}

/**
 * The command that updates this Jarbas, from the real path of its running code (`file`): pnpm's when the file lies in a pnpm store (a `.pnpm`
 * folder, or pnpm's `pnpm/global` folder), npm's when it lies under any other `node_modules` folder, and undefined when it lies under none
 * (a source clone, where the user updates with git). Only whole path segments count, so a folder named `my_node_modules` is no install.
 * Pure: it looks at the string only. The path itself never leaves this function.
 */
export function updateCommand(file: string): UpdateCommand | undefined {
  const segments = file.split(/[\\/]+/).filter((segment) => segment !== "");
  if (!segments.includes("node_modules")) return undefined;
  if (segments.includes(".pnpm") || hasPair(segments, "pnpm", "global")) return UPDATE_COMMANDS.pnpm;
  return UPDATE_COMMANDS.npm;
}

