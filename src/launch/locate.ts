import type { GuardHook } from "../process/child-guard.js";
import { runBounded } from "../process/run-bounded.js";
import type { SpawnFn } from "../process/run-bounded.js";
import { OSASCRIPT_PATH, OSASCRIPT_TIMEOUT_MS, itermSelectArgs, parseItermSelect } from "./iterm.js";
import type { ItermAvailability, ItermSelect } from "./iterm.js";
import { spawnOsascriptSelect } from "./osascript-spawn.js";
import { spawnPs } from "./ps-spawn.js";
import { spawnTmuxPanes } from "./tmux-spawn.js";
import type { TmuxAvailability } from "./tmux.js";
import { isTtyName } from "./tty.js";

/**
 * Where a running process can be reached: a tmux pane of the server Jarbas runs in, by its pane ID (`%12`), or else, when the iTerm2 targets are
 * available, the terminal name (`ttys003`) that an iTerm2 session may own. The second is only a candidate: the select script decides.
 */
export type RunningLocation = { kind: "tmux-pane"; pane: string } | { kind: "iterm"; tty: string };

/** The arguments that ask which terminal process `pid` uses, with no header line, the same on macOS and Linux. `spawnPs` starts exactly these. */
export function psArgs(pid: number): string[] {
  return ["-o", "tty=", "-p", String(pid)];
}
/** The arguments that list every pane of the tmux server as `<pane tty> <pane id>` lines; the format is one argument. `spawnTmuxPanes` starts exactly these. */
export const PANES_ARGS: readonly string[] = ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"];

/** The program name `ps` is found under on PATH. */
export const PS_PROGRAM = "ps";
/** How long `ps` may run, in milliseconds. It answers at once. */
export const PS_DEADLINE_MS = 2000;
/** The most `ps` may print. One terminal name is a few bytes; more is not an answer. */
export const PS_MAX_BYTES = 1024;
/** How long `tmux list-panes` may run, in milliseconds. */
export const PANES_DEADLINE_MS = 2000;
/** The most `tmux list-panes` may print: about 30 bytes a pane. More is not an answer. */
export const PANES_MAX_BYTES = 64 * 1024;

/** How long the iTerm2 select script may run, in milliseconds: the same as an iTerm2 open, because the first run waits for the macOS Automation question. */
export const SELECT_DEADLINE_MS = OSASCRIPT_TIMEOUT_MS;
/** The most the select script may print: one short word. More is not an answer. */
export const SELECT_MAX_BYTES = 64;

const PANE_ID = /^%\d+$/;

/** The terminal name in what `ps -o tty=` printed, or undefined when the process has none (`??`, `?`, empty) or the output does not fit. */
export function parseTty(stdout: string): string | undefined {
  const name = stdout.trim();
  return isTtyName(name) ? name : undefined;
}

/**
 * The pane whose terminal is `/dev/<tty>` in what `tmux list-panes -F "#{pane_tty} #{pane_id}"` printed. A line counts only as exactly a terminal
 * path, one space, and a pane ID such as `%12`. No match, or more than one pane on that terminal, is undefined.
 */
export function findPane(stdout: string, tty: string): string | undefined {
  const device = `/dev/${tty}`;
  const panes = stdout.split("\n").flatMap((line) => {
    const parts = line.trimEnd().split(" ");
    if (parts.length !== 2 || parts[0] !== device || parts[1] === undefined || !PANE_ID.test(parts[1])) return [];
    return [parts[1]];
  });
  return panes.length === 1 ? panes[0] : undefined;
}

/** What every bounded read here takes besides its program: the abort, and the stop details (tests). */
interface ReadDeps {
  /** Stops the read: nothing starts once it is aborted, and a live child is stopped. */
  signal?: AbortSignal;
  /** Each wait while stopping a child (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child are registered (tests; default: process). */
  processHook?: GuardHook;
}

export interface LocateDeps extends ReadDeps {
  /** Whether Jarbas runs inside tmux with tmux found. */
  tmux: TmuxAvailability;
  /** Whether the iTerm2 targets are available (`itermAvailability`: macOS, inside iTerm2, not over ssh, osascript present). */
  iterm: ItermAvailability;
  /** The absolute path of `ps`, found on PATH without starting anything, or undefined. */
  findPs: () => Promise<string | undefined>;
  /** Starts `ps` (tests). Defaults to the one module that starts it. */
  psSpawn?: SpawnFn;
  /** Starts `tmux list-panes` (tests). Defaults to the tmux spawn module. */
  panesSpawn?: SpawnFn;
}

/** Runs one bounded read and returns stdout for exit code 0, or undefined for anything else. stderr is never read. */
async function readOnce(deps: ReadDeps, command: string, spawnProcess: SpawnFn, args: string[], limits: { deadlineMs: number; maxOutputBytes: number }): Promise<string | undefined> {
  const { code, stdout } = await runBounded({ command, spawnProcess, signal: deps.signal, graceMs: deps.graceMs, processHook: deps.processHook, ...limits }, args);
  return code === 0 ? stdout : undefined;
}

/** The terminal of the process `pid` from `ps -o tty= -p <pid>`, or undefined (no `ps`, a failure, no terminal, output that does not fit). */
async function readTty(pid: number, deps: LocateDeps): Promise<string | undefined> {
  const ps = deps.signal?.aborted ? undefined : await deps.findPs();
  if (ps === undefined || deps.signal?.aborted) return undefined;
  const psSpawn = deps.psSpawn ?? ((program: string) => spawnPs(program, pid));
  const out = await readOnce(deps, ps, psSpawn, psArgs(pid), { deadlineMs: PS_DEADLINE_MS, maxOutputBytes: PS_MAX_BYTES });
  return out === undefined ? undefined : parseTty(out);
}

/** The pane of this tmux server on the terminal `tty`, from `tmux list-panes -a -F "#{pane_tty} #{pane_id}"`, or undefined. */
async function readPane(tmuxPath: string, tty: string, deps: LocateDeps): Promise<string | undefined> {
  const panesSpawn = deps.panesSpawn ?? ((program: string) => spawnTmuxPanes(program));
  const out = await readOnce(deps, tmuxPath, panesSpawn, [...PANES_ARGS], { deadlineMs: PANES_DEADLINE_MS, maxOutputBytes: PANES_MAX_BYTES });
  return out === undefined ? undefined : findPane(out, tty);
}

/**
 * Where the process `pid` can be reached, or undefined. Provider-neutral: it knows only a process ID, and it changes nothing. Only when tmux
 * (Jarbas inside tmux) or iTerm2 (the iTerm2 targets available) can be reached does it ask `ps -o tty= -p <pid>` for the process's terminal, once
 * for both. Then tmux first: inside tmux, `tmux list-panes -a -F "#{pane_tty} #{pane_id}"` and a match on `/dev/<tty>` gives the pane. Else, with
 * iTerm2 available, the terminal is returned as an iTerm2 candidate. Each read is bounded (deadline, output cap); a failure, a timeout, an abort,
 * or output that does not fit is undefined. The terminal name and the pane ID are returned or dropped, never kept, logged, or shown.
 */
export async function locateRunning(pid: number, deps: LocateDeps): Promise<RunningLocation | undefined> {
  if ((!deps.tmux.available && !deps.iterm.available) || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  try {
    const tty = await readTty(pid, deps);
    if (tty === undefined) return undefined;
    if (deps.tmux.available) {
      const pane = await readPane(deps.tmux.tmuxPath, tty, deps);
      if (pane !== undefined) return { kind: "tmux-pane", pane };
    }
    return deps.iterm.available && !deps.signal?.aborted ? { kind: "iterm", tty } : undefined;
  } catch {
    return undefined; // The reason is dropped: it can quote a path.
  }
}

export interface SelectDeps extends ReadDeps {
  /** The ID of the iTerm2 session Jarbas runs in (`itermSessionId`), or empty when it is not known. That session is never selected. */
  own: string;
  /** Starts osascript (tests). Defaults to the select read of the osascript spawn module. */
  spawnProcess?: SpawnFn;
}

/**
 * Brings the iTerm2 session on the terminal `tty` to the front with the fixed select script, run once through `/usr/bin/osascript` with the
 * terminal and `own` as arguments. It resolves the word the script printed (`found`, `missing`, `self`), or undefined for a failure: a terminal
 * name that does not fit (nothing starts), a non-zero exit (an AppleScript error, a refused permission), a timeout, an abort, or any other output.
 * Nothing osascript printed is kept, logged, or shown.
 */
export async function selectItermSession(tty: string, deps: SelectDeps): Promise<ItermSelect | undefined> {
  try {
    const args = itermSelectArgs(tty, deps.own);
    const spawnProcess = deps.spawnProcess ?? ((program: string) => spawnOsascriptSelect(program, tty, deps.own));
    const out = await readOnce(deps, OSASCRIPT_PATH, spawnProcess, args, { deadlineMs: SELECT_DEADLINE_MS, maxOutputBytes: SELECT_MAX_BYTES });
    return out === undefined ? undefined : parseItermSelect(out);
  } catch {
    return undefined; // The reason is dropped: it can quote a path or what osascript printed.
  }
}
