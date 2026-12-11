import { encodePayload } from "./native-payload.js";
import type { NativeRequest } from "./native-payload.js";
import { openNativeText } from "./self-command.js";
import type { Availability } from "./terminal.js";
import { isTtyName } from "./tty.js";

/** Where the new iTerm2 session goes: a tab of the current window, or a window of its own. */
type ItermMode = "tab" | "window";

/** Where osascript lives on every macOS. Always run by this absolute path, never looked up on PATH. */
export const OSASCRIPT_PATH = "/usr/bin/osascript";

/**
 * After this long osascript is killed: an open counts as timed out, a select as failed. The first run asks macOS for the Automation permission
 * and waits for the user's answer, which is the usual reason it hangs.
 */
export const OSASCRIPT_TIMEOUT_MS = 10_000;

/** What decides whether the iTerm2 targets can be used. Passed in, never read from `process` here. */
export interface ItermEnvironment {
  platform: NodeJS.Platform;
  env: { LC_TERMINAL?: string; TERM_PROGRAM?: string; SSH_CONNECTION?: string; SSH_TTY?: string };
  /** True when `OSASCRIPT_PATH` exists. */
  osascriptExists: boolean;
}

/** Whether the iTerm2 targets can be used: the plain terminal availability, with no detail of its own. */
export type ItermAvailability = Availability;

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
  unsupportedPath: "Cannot open in iTerm2: Jarbas's install path is not supported.",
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

/** What the select script prints, exactly one of these words: the session was brought to the front, no session has that terminal, or the one that has it is the session Jarbas runs in (nothing was selected). */
export type ItermSelect = "found" | "missing" | "self";
const SELECT_WORDS: readonly ItermSelect[] = ["found", "missing", "self"];

/**
 * The fixed AppleScript that brings a running session to the front, one `-e` argument per line. Data reaches it only through `on run argv`
 * (item 1 the terminal device `/dev/<tty>`, item 2 the ID of the session Jarbas runs in, or empty) and is never written into this source. It
 * looks through every session of every tab of every window for the one whose `tty` is that device. When that session is Jarbas's own, it selects
 * nothing and prints `self`; otherwise it selects the window, the tab, and the session, activates iTerm2, and prints `found`. No match, or
 * iTerm2 not running (it is never started by this), prints `missing`. Any error makes osascript exit non-zero.
 */
export const ITERM_SELECT_SCRIPT: readonly string[] = [
  "on run argv",
  "set theDevice to item 1 of argv",
  "set ownSession to item 2 of argv",
  "if application id \"com.googlecode.iterm2\" is not running then return \"missing\"",
  "tell application id \"com.googlecode.iterm2\"",
  "repeat with aWindow in windows",
  "repeat with aTab in tabs of aWindow",
  "repeat with aSession in sessions of aTab",
  "if tty of aSession is theDevice then",
  "if ownSession is not \"\" and id of aSession is ownSession then return \"self\"",
  "select aWindow",
  "select aTab",
  "select aSession",
  "activate",
  "return \"found\"",
  "end if",
  "end repeat",
  "end repeat",
  "end repeat",
  "end tell",
  "return \"missing\"",
  "end run",
];

/** An iTerm2 session ID (a UUID), as the part after `:` in `ITERM_SESSION_ID` (`w0t1p0:<UUID>`). */
const SESSION_ID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

/** The ID of the iTerm2 session Jarbas runs in, from `ITERM_SESSION_ID`, or empty when it is missing or does not fit exactly. Pure. */
export function itermSessionId(value: string | undefined): string {
  const parts = (value ?? "").split(":");
  const id = parts.length === 2 ? parts[1] ?? "" : "";
  return SESSION_ID.test(id) ? id : "";
}

/**
 * The osascript arguments (without the program) that run the select script for the terminal `tty` (as `ps` printed it, `ttys003`), with `own`
 * the ID of Jarbas's own session or empty. Both are checked again here and travel only as arguments: a terminal name that does not fit the strict
 * pattern, or an ID that is not empty and not a session ID, throws before anything can start. Pure.
 */
export function itermSelectArgs(tty: string, own: string): string[] {
  if (!isTtyName(tty)) throw new Error("itermSelectArgs needs a valid terminal name");
  if (own !== "" && !SESSION_ID.test(own)) throw new Error("itermSelectArgs needs a valid session ID or none");
  return [...ITERM_SELECT_SCRIPT.flatMap((line) => ["-e", line]), `/dev/${tty}`, own];
}

/** The word the select script printed, or undefined for anything else. Only one trailing line break is allowed around it. Pure. */
export function parseItermSelect(stdout: string): ItermSelect | undefined {
  const word = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
  return SELECT_WORDS.find((known) => known === word);
}

/** The full osascript command line (osascript first): the script lines, then the mode and the command text as its arguments. Pure. */
export function osascriptArgv(mode: ItermMode, text: string): string[] {
  return [OSASCRIPT_PATH, ...ITERM_SCRIPT.flatMap((line) => ["-e", line]), mode, text];
}

/**
 * Builds the opener for the iTerm2 targets. `selfWords` are the checked words that start Jarbas again
 * (`checkedSelfWords`), undefined when they could not be found. It writes the command text that makes the new tab run
 * `jarbas open-native <payload>` (refusing with a fixed text when an install path does not fit the
 * safe alphabet), puts `searchPath` (the injected `PATH` of Jarbas's own environment, left out when it is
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
