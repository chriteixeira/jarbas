import { encodePayload } from "./native-payload.js";
import type { NativeRequest } from "./native-payload.js";
import { openNativeText } from "./self-command.js";

/** Where the new iTerm2 session goes: a tab of the current window, or a window of its own. */
export type ItermMode = "tab" | "window";

/** Where osascript lives on every macOS. Always run by this absolute path, never looked up on PATH. */
export const OSASCRIPT_PATH = "/usr/bin/osascript";

/** What decides whether the iTerm2 targets can be used. Passed in, never read from `process` here. */
export interface ItermEnvironment {
  platform: NodeJS.Platform;
  env: { LC_TERMINAL?: string; TERM_PROGRAM?: string; SSH_CONNECTION?: string; SSH_TTY?: string };
  /** True when `OSASCRIPT_PATH` exists. */
  osascriptExists: boolean;
}

export type ItermAvailability = { available: true } | { available: false; reason: string };

/** How an osascript run ended. Nothing it printed is read: only the exit status and the timeout tell them apart. */
export type OsascriptOutcome = "ok" | "failed" | "timeout";

/** Starts osascript with the full argument array (the program first). Never rejects. */
export type OsascriptSpawn = (argv: string[]) => Promise<OsascriptOutcome>;

/** Opens an already checked request in a new iTerm2 tab or window and resolves with one fixed status line. Never throws. */
export type OpenInIterm = (request: NativeRequest, mode: ItermMode) => Promise<string>;

/** Fixed texts. They never carry a path, a session ID, or anything osascript printed. */
export const ITERM_TEXTS = {
  notInIterm: "not in iTerm2",
  opened: (mode: ItermMode): string => `Opened in a new iTerm2 ${mode}.`,
  permission: "Cannot open in iTerm2: allow Automation for iTerm2 in Privacy & Security.",
  failed: (mode: ItermMode): string => `Cannot open in iTerm2: the new ${mode} could not be created.`,
  unsupportedPath: "Cannot open in iTerm2: Mirante's install path is not supported.",
} as const;

/**
 * True on macOS inside iTerm2 with osascript present. `LC_TERMINAL` is checked as well as
 * `TERM_PROGRAM` because inside tmux `TERM_PROGRAM` is `tmux` while `LC_TERMINAL` survives, so the
 * tmux and the iTerm2 targets can both be available. Not available over ssh (`SSH_CONNECTION` or
 * `SSH_TTY` set and not empty): iTerm2 forwards `LC_TERMINAL` on purpose, so a remote Mac would look like
 * iTerm2 while a new tab would open on its own screen. Pure.
 */
export function itermAvailability({ platform, env, osascriptExists }: ItermEnvironment): ItermAvailability {
  const inIterm = env.LC_TERMINAL === "iTerm2" || env.TERM_PROGRAM === "iTerm.app";
  const overSsh = Boolean(env.SSH_CONNECTION) || Boolean(env.SSH_TTY);
  return platform === "darwin" && inIterm && !overSsh && osascriptExists ? { available: true } : { available: false, reason: ITERM_TEXTS.notInIterm };
}

/**
 * The fixed AppleScript, one `-e` argument per line. Data reaches it only through `on run argv`
 * (item 1 the mode, item 2 the command text) and is never written into this source. It raises an
 * error, so osascript exits non-zero, when iTerm2 is not running or the mode is unknown, and it
 * returns nothing, so a zero exit means the tab or window was asked for.
 */
export const ITERM_SCRIPT: readonly string[] = [
  "on run argv",
  "set openMode to item 1 of argv",
  "set theCommand to item 2 of argv",
  "if application id \"com.googlecode.iterm2\" is not running then error \"not running\" number 1001",
  "if openMode is not \"tab\" and openMode is not \"window\" then error \"bad mode\" number 1002",
  "tell application id \"com.googlecode.iterm2\"",
  "if openMode is \"tab\" and (count of windows) > 0 then",
  "tell current window",
  "create tab with default profile command theCommand",
  "end tell",
  "else",
  "create window with default profile command theCommand",
  "end if",
  "end tell",
  "return",
  "end run",
];

/** The full osascript command line (osascript first): the script lines, then the mode and the command text as its arguments. Pure. */
export function osascriptArgv(mode: ItermMode, text: string): string[] {
  return [OSASCRIPT_PATH, ...ITERM_SCRIPT.flatMap((line) => ["-e", line]), mode, text];
}

/**
 * Builds the opener for the iTerm2 targets. `selfWords` are the checked words that start Mirante again
 * (`checkedSelfWords`), undefined when they could not be found. It writes the command text that makes the new tab run
 * `mirante open-native <payload>` (refusing with a fixed text when an install path does not fit the
 * safe alphabet), puts `searchPath` (the injected `PATH` of Mirante's own environment, left out when it is
 * empty or missing) into the payload so the new tab can find `node` for a CLI that is a `#!/usr/bin/env node`
 * script (a `PATH` that is too long or holds a control character fails the open), passes the argument array to the injected spawn, and maps how it ended to a fixed
 * text: a zero exit is success, a timeout is most likely the macOS Automation permission waiting for
 * an answer, and anything else is a failure. It starts nothing itself.
 */
export function createItermOpener(
  iterm: ItermAvailability, selfWords: readonly string[] | undefined, spawn: OsascriptSpawn, searchPath: string | undefined,
): OpenInIterm {
  return async (request, mode) => {
    if (!iterm.available) return ITERM_TEXTS.failed(mode);
    const payload = encodePayload(searchPath ? { ...request, pathEnv: searchPath } : request);
    if (payload === undefined) return ITERM_TEXTS.failed(mode);
    const text = openNativeText(selfWords, payload);
    if (text === undefined) return ITERM_TEXTS.unsupportedPath;
    try {
      const outcome = await spawn(osascriptArgv(mode, text));
      if (outcome === "ok") return ITERM_TEXTS.opened(mode);
      return outcome === "timeout" ? ITERM_TEXTS.permission : ITERM_TEXTS.failed(mode);
    } catch {
      return ITERM_TEXTS.failed(mode);
    }
  };
}
