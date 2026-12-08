import { z } from "zod";
import { isNativeId } from "../../catalog/catalog.js";
import type { GuardHook } from "../../process/child-guard.js";
import { runBounded } from "../../process/run-bounded.js";
import type { SpawnFn } from "../../process/run-bounded.js";
import { RUNNING_STATUSES } from "../running.js";
import type { RunningSession } from "../running.js";
import { spawnClaudeAgents } from "./agents-spawn.js";

/** The arguments of the read: Claude Code prints its running sessions as JSON and exits. The spawn module starts exactly these and nothing else. */
const AGENTS_ARGS: readonly string[] = ["agents", "--json"];
/** How long one `claude agents --json` may run, in milliseconds. It answers in about half a second. Then SIGTERM, one grace period, SIGKILL, one more. */
export const AGENTS_DEADLINE_MS = 5000;
/** One wait after SIGTERM and one after SIGKILL. */
export const AGENTS_GRACE_MS = 300;
/** Stdout is read up to this many bytes. A larger reply stops the child and counts as nothing running. */
export const AGENTS_MAX_BYTES = 256 * 1024;

/**
 * The three fields of one element that Jarbas keeps. Unknown keys (`cwd`, `name`, `kind`, `startedAt`, and the rest) are stripped by the parse and
 * never reach the result. An element without a live `pid` or a known `status` (a background session that ended, or a state Jarbas does not know) does not fit.
 */
const elementSchema = z.object({
  sessionId: z.string().refine((id) => isNativeId("claude-code", id)),
  pid: z.int().positive(),
  status: z.enum(RUNNING_STATUSES),
});

/**
 * The running sessions in what `claude agents --json` printed: a JSON array, read one element at a time. An element that does not fit is skipped;
 * anything else than an array (bad JSON, an object, nothing) is an empty list. Each result is built from scratch from the three kept fields.
 */
export function parseRunning(stdout: string): RunningSession[] {
  let document: unknown;
  try {
    document = JSON.parse(stdout);
  } catch {
    return [];
  }
  if (!Array.isArray(document)) return [];
  return document.flatMap((element: unknown): RunningSession[] => {
    const parsed = elementSchema.safeParse(element);
    if (!parsed.success) return [];
    return [{ provider: "claude-code", nativeId: parsed.data.sessionId, pid: parsed.data.pid, status: parsed.data.status }];
  });
}

export interface ClaudeRunningOptions {
  /** Starts the child. Defaults to the module that starts only `claude agents --json`; tests inject a fake. */
  spawnProcess?: SpawnFn;
  /** Stops the run: nothing is started when it is already aborted, and a live child is stopped. The result is then empty. */
  signal?: AbortSignal;
  /** Each wait while stopping the child (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child are registered (default: process). */
  processHook?: GuardHook;
}

/**
 * Starts `<command> agents --json` once and returns the running sessions it reported. A program that could not be started (an older Claude Code
 * without the command among other things), a non-zero exit, a timeout, too much output, or a reply that is not a JSON array: all give an empty
 * list. The reason is never kept, and neither are the output and the program path. `command` is the absolute path that detection found. The run
 * itself is `runBounded` (deadline, output cap, kill escalation, `guardChild`, stderr drained and discarded).
 */
export async function readClaudeRunning(command: string, options: ClaudeRunningOptions = {}): Promise<RunningSession[]> {
  try {
    const spawnProcess = options.spawnProcess ?? ((program: string) => spawnClaudeAgents(program));
    const { code, stdout } = await runBounded({
      command, spawnProcess, deadlineMs: AGENTS_DEADLINE_MS, graceMs: options.graceMs ?? AGENTS_GRACE_MS,
      maxOutputBytes: AGENTS_MAX_BYTES, processHook: options.processHook, signal: options.signal,
    }, [...AGENTS_ARGS]);
    return code === 0 ? parseRunning(stdout) : [];
  } catch {
    return [];
  }
}
