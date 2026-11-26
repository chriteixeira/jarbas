import path from "node:path";

/** How the running Mirante was started: the values `process` holds. Passed in, never read from `process` here. */
export interface SelfInvocation {
  /** `process.execPath`: the node binary. */
  execPath: string;
  /** `process.argv[1]`: the entry script (`dist/bin/mirante.js` when built, `bin/mirante.ts` under tsx). */
  entry: string | undefined;
  /** `process.execArgv`: under tsx it holds `--import <url of tsx/dist/loader.mjs>`. */
  execArgv: readonly string[];
}

/**
 * The only characters a word of an iTerm2 command text may hold. iTerm2's `command` is one string whose
 * parsing rules are not documented, so nothing in it may mean anything to a shell, to a splitter on
 * quotes or backslashes, or to an interpolation: letters, digits, and `/._-`. Words are joined by single spaces.
 */
export const COMMAND_WORD = /^[A-Za-z0-9/._-]+$/;
/** What a whole command text always matches. */
export const COMMAND_TEXT = /^[A-Za-z0-9/._-]+( [A-Za-z0-9/._-]+)*$/;

/** The hidden subcommand the new tab runs. */
export const OPEN_NATIVE_COMMAND = "open-native";

/** The dev entry, relative to the repository root. */
const DEV_ENTRY = path.join("bin", "mirante.ts");
/** tsx's loader, relative to the repository root (through the `node_modules/tsx` link, whose target holds `@`). */
const TSX_LOADER_FILE = path.join("node_modules", "tsx", "dist", "loader.mjs");
const TSX_LOADER = /\/tsx\/dist\/loader\.mjs$/;

function underTsx(execArgv: readonly string[]): boolean {
  return execArgv.some((arg, index) => TSX_LOADER.test(arg) && index > 0 && execArgv[index - 1] === "--import");
}

/**
 * The words that start this Mirante again, before the subcommand: `[node, entry]` when built
 * (`node dist/bin/mirante.js`, or a link to it), and `[node, --import, <repo>/node_modules/tsx/dist/loader.mjs,
 * <repo>/bin/mirante.ts]` in dev mode, where plain node cannot run the `.ts` entry. The loader runs in
 * the same process: tsx's own command line would keep a parent that SIGKILLs Mirante on Ctrl+C when it
 * does not answer within 30 ms, which it cannot while `spawnSync` blocks, so the session would end. The
 * loader is taken through the repository's `node_modules/tsx` link, found from the entry's folder.
 * Undefined for any other shape (a `.ts` entry not under tsx, or not at `bin/mirante.ts`, a relative path).
 * Pure: the caller checks that the files exist.
 */
export function selfWords(self: SelfInvocation): string[] | undefined {
  const { execPath, entry, execArgv } = self;
  if (entry === undefined || !path.isAbsolute(execPath) || !path.isAbsolute(entry)) return undefined;
  if (!/\.[cm]?tsx?$/.test(entry)) return [execPath, entry];
  if (!underTsx(execArgv) || !entry.endsWith(path.sep + DEV_ENTRY)) return undefined;
  const repo = entry.slice(0, -DEV_ENTRY.length - 1);
  return [execPath, "--import", path.join(repo, TSX_LOADER_FILE), entry];
}

/**
 * The command text for iTerm2: the words joined by single spaces, or undefined when any word is empty
 * or holds a character outside `COMMAND_WORD` (a space in an install path, say). Pure.
 */
export function commandText(words: readonly string[]): string | undefined {
  if (words.length === 0 || !words.every((word) => COMMAND_WORD.test(word))) return undefined;
  return words.join(" ");
}

/**
 * `selfWords` with every file checked: undefined unless each path among them (node, the entry, tsx's
 * loader) is an existing file. Never throws.
 */
export async function checkedSelfWords(self: SelfInvocation, isFile: (file: string) => Promise<boolean>): Promise<string[] | undefined> {
  const words = selfWords(self);
  if (words === undefined) return undefined;
  try {
    const found = await Promise.all(words.filter((word) => path.isAbsolute(word)).map((word) => isFile(word)));
    return found.every(Boolean) ? words : undefined;
  } catch {
    return undefined;
  }
}

/** The whole command text that makes the new tab run `open-native <payload>`, or undefined when it cannot be written safely. Pure. */
export function openNativeText(words: readonly string[] | undefined, payloadHex: string): string | undefined {
  return words === undefined ? undefined : commandText([...words, OPEN_NATIVE_COMMAND, payloadHex]);
}
