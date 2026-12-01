import { ProcessError, runBounded } from "../../process/run-bounded.js";
import type { RunResult, SpawnFn } from "../../process/run-bounded.js";
import type { GuardHook } from "../../process/child-guard.js";
import { ProviderUnavailableError } from "../types.js";
import { spawnOpencode } from "./spawn.js";

export { DRAIN_MS, GRACE_MS, MAX_OUTPUT_BYTES } from "../../process/run-bounded.js";
export type { RunResult, SpawnFn } from "../../process/run-bounded.js";

export type OpencodeErrorCode = "E_SPAWN" | "E_VERSION" | "E_EXIT" | "E_TIMEOUT" | "E_PROTOCOL" | "E_ABORTED";
const MESSAGES: Record<OpencodeErrorCode, string> = {
  E_SPAWN: "opencode could not be started",
  E_VERSION: "opencode is not version 2 or newer",
  E_EXIT: "opencode exited with an error",
  E_TIMEOUT: "opencode did not answer in time",
  E_PROTOCOL: "opencode sent an unusable reply",
  E_ABORTED: "opencode run was cancelled",
};

/**
 * Every message is fixed text chosen by Mirante. stdout, stderr, the program path, and session IDs can
 * quote input (an `api` error body repeats what was sent), so none of them is ever put into an error.
 * The name and the code reach the screen (`describeListingError`), so both stay as they are.
 */
export class OpencodeError extends Error {
  constructor(readonly code: OpencodeErrorCode) {
    super(MESSAGES[code]);
    this.name = "OpencodeError";
  }
}

/** What every call to `runOpencode` needs, and what the listing and the exists check pass along. */
export interface OpencodeOptions {
  /** The absolute path of the program to run, as found by detection. Never a bare name. */
  command: string;
  /** Starts `opencode` (default: `spawnOpencode`). Tests pass a fake. */
  spawnProcess?: SpawnFn;
  /** Each wait while stopping the child: after SIGTERM, after SIGKILL (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child (exit, SIGHUP, SIGTERM) are registered (default: process). */
  processHook?: GuardHook;
  /** The most stdout bytes read before the child is stopped and the reply counts as unusable (default: `MAX_OUTPUT_BYTES`). */
  maxOutputBytes?: number;
  /** Cancels the run, see `RunOptions` of `runBounded`. Nothing sets it by default. */
  signal?: AbortSignal;
}

export interface RunOptions extends OpencodeOptions {
  /** How long the command may run, in milliseconds. The caller passes the time left of its own deadline. */
  deadlineMs: number;
}

/** A program that does not exist is "not installed" (`ProviderUnavailableError`); every other failure of the runner is the `OpencodeError` with the same code. */
function translate(error: unknown): unknown {
  if (!(error instanceof ProcessError)) return error;
  return error.code === "E_NOT_FOUND" ? new ProviderUnavailableError() : new OpencodeError(error.code);
}

/**
 * Runs one `opencode` command through the shared bounded runner (`runBounded`: deadline, output cap, drain
 * wait, abort signal, kill escalation, `guardChild`, stderr drained and discarded) and resolves with its exit
 * code and stdout. Fails with a fixed `OpencodeError`, or `ProviderUnavailableError` when the program does not exist.
 */
export async function runOpencode(options: RunOptions, args: string[]): Promise<RunResult> {
  try {
    return await runBounded({ ...options, spawnProcess: options.spawnProcess ?? spawnOpencode }, args);
  } catch (error) {
    throw translate(error);
  }
}
