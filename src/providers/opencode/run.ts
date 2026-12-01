import type { Readable } from "node:stream";
import { guardChild } from "../../launch/child-guard.js";
import type { GuardHook } from "../../launch/child-guard.js";
import { isMissing } from "../../storage/errors.js";
import { ProviderUnavailableError } from "../types.js";
import { spawnOpencode } from "./spawn.js";

/** Stdout is read up to this many bytes. A larger reply stops the child and counts as unusable. */
export const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
/** One wait after SIGTERM and one after SIGKILL. */
export const GRACE_MS = 300;
/** After the child has exited, stdout gets this long to end. Then both streams are destroyed and what was read is used. */
export const DRAIN_MS = 200;

/** The part of a child process that `runOpencode` uses. A real child process satisfies it. stdin is closed, so it has none. */
export interface OpencodeProcess {
  stdout: Readable;
  stderr: Readable;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: "error", listener: (error: NodeJS.ErrnoException) => void): unknown;
  on(event: "exit" | "close", listener: (code: number | null) => void): unknown;
}
export type SpawnFn = (command: string, args: string[]) => OpencodeProcess;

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
  spawnProcess?: SpawnFn;
  /** Each wait while stopping the child: after SIGTERM, after SIGKILL (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child (exit, SIGHUP, SIGTERM) are registered (default: process). */
  processHook?: GuardHook;
  /** The most stdout bytes read before the child is stopped and the reply counts as unusable (default: `MAX_OUTPUT_BYTES`). */
  maxOutputBytes?: number;
  /**
   * Cancels the run. Already aborted: nothing is started and the call fails with `E_ABORTED`. Aborted while the child
   * lives: the normal stop sequence (SIGTERM, one grace period, SIGKILL, one more) and `E_ABORTED`. Nothing sets it by default.
   */
  signal?: AbortSignal;
}

export interface RunOptions extends OpencodeOptions {
  /** How long the command may run, in milliseconds. The caller passes the time left of its own deadline. */
  deadlineMs: number;
}

export interface RunResult {
  code: number | null;
  stdout: string;
}

/** A missing program is "not installed". Any other spawn failure (ENOEXEC from a placeholder script too) is E_SPAWN. */
function spawnFailure(error: unknown): Error {
  return isMissing(error) ? new ProviderUnavailableError() : new OpencodeError("E_SPAWN");
}

function start(options: RunOptions, args: string[]): OpencodeProcess {
  try {
    return (options.spawnProcess ?? spawnOpencode)(options.command, args);
  } catch (error) {
    throw spawnFailure(error);
  }
}

/** Collects stdout up to `maxBytes`. `onOverflow` is called once when the cap is passed. */
function collect(stdout: Readable, maxBytes: number, onOverflow: () => void): () => string {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let overflowed = false;
  stdout.on("data", (chunk: Buffer | string) => {
    if (overflowed) return;
    const piece = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    bytes += piece.length;
    if (bytes > maxBytes) { overflowed = true; chunks.length = 0; onOverflow(); return; }
    chunks.push(piece);
  });
  stdout.on("error", () => undefined);
  return () => Buffer.concat(chunks).toString("utf8");
}

/**
 * Runs one `opencode` command and resolves with its exit code and stdout. stderr is drained and
 * discarded, never read. A live child is guarded (`guardChild`) so it cannot outlive Mirante. When the
 * deadline passes, or stdout grows past `MAX_OUTPUT_BYTES` (or `maxOutputBytes`), the child gets SIGTERM, then SIGKILL after
 * one grace period, and the call fails after at most one more: the worst case is `deadlineMs` plus two
 * grace periods. It settles when the child has exited and stdout has ended, but never waits longer than
 * `DRAIN_MS` for the end: a grandchild that keeps the pipes open (OpenCode's private server, say) must
 * not turn a good reply into a timeout, so the streams are destroyed and what was read is used. The
 * child is not started in its own process group: that would keep the terminal's Ctrl+C from reaching it
 * during `mirante sync`, and `guardChild` does not cover SIGINT. Fails with a fixed `OpencodeError`, or
 * `ProviderUnavailableError` when the program does not exist. An optional `signal` cancels the run, see `RunOptions`.
 */
export function runOpencode(options: RunOptions, args: string[]): Promise<RunResult> {
  const graceMs = options.graceMs ?? GRACE_MS;
  return new Promise<RunResult>((resolve, reject) => {
    if (options.signal?.aborted) throw new OpencodeError("E_ABORTED"); // Nothing is started.
    const child = start(options, args); // A throw here rejects the promise.
    const release = guardChild(child, options.processHook ?? process);
    const timers = new Set<NodeJS.Timeout>();
    let failure: Error | undefined;
    let signalled = false;
    let settled = false;
    let exited = false;
    let exitCode: number | null = null;
    let ended = false;
    const clearTimers = (): void => { for (const timer of timers) clearTimeout(timer); timers.clear(); };
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", onAbort);
      release();
      clearTimers();
      finish();
    };
    const finish = (): void => settle(() => {
      child.stdout.destroy();
      child.stderr.destroy();
      if (failure) reject(failure); else resolve({ code: exitCode, stdout: output() });
    });
    const signal = (name: NodeJS.Signals): void => {
      signalled = true;
      try { child.kill(name); } catch { /* The child may already be gone. */ }
    };
    const stop = (error: Error): void => {
      if (failure || exited) return;
      failure = error;
      signal("SIGTERM");
      timers.add(setTimeout(() => {
        signal("SIGKILL");
        timers.add(setTimeout(finish, graceMs));
      }, graceMs));
    };
    function onAbort(): void { stop(new OpencodeError("E_ABORTED")); }
    const onExit = (code: number | null): void => {
      if (exited) return;
      exited = true;
      exitCode = code;
      clearTimers(); // Nothing is left to signal, and the deadline no longer applies.
      if (failure || ended) finish(); else timers.add(setTimeout(finish, DRAIN_MS));
    };
    // Past the cap while the child lives: stop it. Past the cap after it exited (the pipes held open by a grandchild): nothing is left to stop, but the reply is just as unusable.
    const overflow = (): void => { if (exited) failure ??= new OpencodeError("E_PROTOCOL"); else stop(new OpencodeError("E_PROTOCOL")); };
    const output = collect(child.stdout, options.maxOutputBytes ?? MAX_OUTPUT_BYTES, overflow);
    child.stdout.on("end", () => { ended = true; if (exited) finish(); });
    child.stderr.on("error", () => undefined);
    child.stderr.resume(); // Drained and discarded. stderr can quote input and is never read.
    timers.add(setTimeout(() => { stop(new OpencodeError("E_TIMEOUT")); }, options.deadlineMs));
    options.signal?.addEventListener("abort", onAbort, { once: true });
    // An error after we sent a signal is about the signal, not about starting the child. A second error event is harmless: settling happens once.
    child.on("error", (error) => { if (!signalled && !exited) settle(() => { reject(spawnFailure(error)); }); });
    child.on("exit", onExit);
    child.on("close", (code) => { onExit(code); finish(); });
  });
}
