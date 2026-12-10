import type { GuardHook } from "../process/child-guard.js";
import { runBounded } from "../process/run-bounded.js";
import type { SpawnFn } from "../process/run-bounded.js";
import { spawnPs } from "./ps-spawn.js";
import { spawnTmuxPanes } from "./tmux-spawn.js";
import type { TmuxAvailability } from "./tmux.js";

/** Where a running process can be reached: today only a tmux pane of the server Jarbas runs in, by its pane ID (`%12`). */
export type PaneLocation = { kind: "tmux-pane"; pane: string };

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

/** A terminal name as `ps` prints it (`ttys003`, `pts/3`): letters and digits, maybe in parts split by `/`. `??`, `?`, and anything else do not fit. */
const TTY = /^[A-Za-z0-9]+(?:\/[A-Za-z0-9]+)*$/;
const TTY_MAX = 32;
const PANE_ID = /^%\d+$/;

/** The terminal name in what `ps -o tty=` printed, or undefined when the process has none (`??`, `?`, empty) or the output does not fit. */
export function parseTty(stdout: string): string | undefined {
  const name = stdout.trim();
  return name.length <= TTY_MAX && TTY.test(name) ? name : undefined;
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

export interface LocateDeps {
  /** Whether Jarbas runs inside tmux with tmux found. Not available: nothing is started. */
  tmux: TmuxAvailability;
  /** The absolute path of `ps`, found on PATH without starting anything, or undefined. */
  findPs: () => Promise<string | undefined>;
  /** Starts `ps` (tests). Defaults to the one module that starts it. */
  psSpawn?: SpawnFn;
  /** Starts `tmux list-panes` (tests). Defaults to the tmux spawn module. */
  panesSpawn?: SpawnFn;
  /** Stops the search: nothing starts once it is aborted, and a live child is stopped. */
  signal?: AbortSignal;
  /** Each wait while stopping a child (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child are registered (tests; default: process). */
  processHook?: GuardHook;
}

/** Runs one bounded read and returns stdout for exit code 0, or undefined for anything else. stderr is never read. */
async function readOnce(deps: LocateDeps, command: string, spawnProcess: SpawnFn, args: string[], limits: { deadlineMs: number; maxOutputBytes: number }): Promise<string | undefined> {
  const { code, stdout } = await runBounded({ command, spawnProcess, signal: deps.signal, graceMs: deps.graceMs, processHook: deps.processHook, ...limits }, args);
  return code === 0 ? stdout : undefined;
}

/**
 * Where the process `pid` can be reached, or undefined. Provider-neutral: it knows only a process ID. Today it finds a tmux pane: only inside tmux
 * (`tmux.available`), it asks `ps -o tty= -p <pid>` for the process's terminal, then `tmux list-panes -a -F "#{pane_tty} #{pane_id}"` for the
 * panes of this server, and matches `/dev/<tty>`. Each read is bounded (deadline, output cap); a failure, a timeout, an abort, or output that does
 * not fit is undefined. The terminal name and the pane ID are returned or dropped, never kept, logged, or shown.
 */
export async function locatePane(pid: number, deps: LocateDeps): Promise<PaneLocation | undefined> {
  if (!deps.tmux.available || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  const { tmuxPath } = deps.tmux;
  try {
    const ps = deps.signal?.aborted ? undefined : await deps.findPs();
    if (ps === undefined || deps.signal?.aborted) return undefined;
    const psSpawn = deps.psSpawn ?? ((program: string) => spawnPs(program, pid));
    const ttyOut = await readOnce(deps, ps, psSpawn, psArgs(pid), { deadlineMs: PS_DEADLINE_MS, maxOutputBytes: PS_MAX_BYTES });
    const tty = ttyOut === undefined ? undefined : parseTty(ttyOut);
    if (tty === undefined) return undefined;
    const panesSpawn = deps.panesSpawn ?? ((program: string) => spawnTmuxPanes(program));
    const panesOut = await readOnce(deps, tmuxPath, panesSpawn, [...PANES_ARGS], { deadlineMs: PANES_DEADLINE_MS, maxOutputBytes: PANES_MAX_BYTES });
    const pane = panesOut === undefined ? undefined : findPane(panesOut, tty);
    return pane === undefined ? undefined : { kind: "tmux-pane", pane };
  } catch {
    return undefined; // The reason is dropped: it can quote a path.
  }
}
