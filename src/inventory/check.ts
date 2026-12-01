import type { GuardHook } from "../launch/child-guard.js";
import { runOpencode } from "../providers/opencode/run.js";
import type { SpawnFn } from "../providers/opencode/run.js";
import { spawnVersion } from "./spawn.js";
import { parseVersion } from "./version.js";

/** How long one `--version` may run, in milliseconds. Then SIGTERM, one grace period, SIGKILL, one more. */
export const VERSION_DEADLINE_MS = 2000;
/** One wait after SIGTERM and one after SIGKILL. */
export const VERSION_GRACE_MS = 300;
/** Stdout is read up to this many bytes. A larger reply stops the child and counts as unusable (`unknown`). */
export const VERSION_MAX_BYTES = 4096;
/** The longest one check takes: the deadline and the two grace periods. */
export const VERSION_WORST_CASE_MS = VERSION_DEADLINE_MS + 2 * VERSION_GRACE_MS;
/**
 * The most Mirante waits, before it hands the terminal over or exits with a command, for aborted checks to end: the two
 * grace periods that stopping a child takes (SIGTERM, then SIGKILL) and a little time for the events to arrive.
 * Past it Mirante goes on anyway; a check that is still running was signalled and is guarded.
 */
export const VERSION_STOP_WAIT_MS = 2 * VERSION_GRACE_MS + 100;

/** Starts `<command> --version`. Replaced in tests. */
export type VersionSpawn = SpawnFn;

export interface VersionCheckOptions {
  spawnProcess?: VersionSpawn;
  /** Each wait while stopping the child (tests). */
  graceMs?: number;
  /** Cancels the check: nothing is started when it is already aborted, and a live child is stopped (SIGTERM, grace, SIGKILL). The result is then undefined. */
  signal?: AbortSignal;
  /** Where the handlers that kill a live child are registered (default: process). */
  processHook?: GuardHook;
}

/**
 * Runs `<command> --version` once and returns the version it printed, or undefined for anything else:
 * a program that could not be started, a non-zero exit, a timeout, too much output, or no readable
 * version. The reason is never kept, and neither are the output and the program path. `command` is the
 * absolute path that detection found. The run itself is `runOpencode` (deadline, output cap, kill
 * escalation, `guardChild`, stderr drained and discarded), with the inventory's own spawn module; that
 * runner's error texts name OpenCode but are never shown here.
 */
export async function runVersionCheck(command: string, options: VersionCheckOptions = {}): Promise<string | undefined> {
  try {
    const spawnProcess = options.spawnProcess ?? ((program: string) => spawnVersion(program));
    const { code, stdout } = await runOpencode({
      command, spawnProcess, deadlineMs: VERSION_DEADLINE_MS, graceMs: options.graceMs ?? VERSION_GRACE_MS,
      maxOutputBytes: VERSION_MAX_BYTES, processHook: options.processHook, signal: options.signal,
    }, ["--version"]);
    return parseVersion(code, stdout);
  } catch {
    return undefined;
  }
}
