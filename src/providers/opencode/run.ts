import type { Readable } from "node:stream";
import { guardChild } from "../../launch/child-guard.js";
import type { GuardHook } from "../../launch/child-guard.js";
import { ProviderUnavailableError } from "../types.js";
import { spawnOpencode } from "./spawn.js";

/** Stdout is read up to this many bytes. A larger reply stops the child and counts as unusable. */
export const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
/** One wait after SIGTERM and one after SIGKILL. */
export const GRACE_MS = 300;

/** The part of a child process that `runOpencode` uses. A real child process satisfies it. stdin is closed, so it has none. */
export interface OpencodeProcess {
  stdout: Readable;
  stderr: Readable;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: "error", listener: (error: NodeJS.ErrnoException) => void): unknown;
  once(event: "close", listener: (code: number | null) => void): unknown;
}
export type SpawnFn = (command: string, args: string[]) => OpencodeProcess;

export type OpencodeErrorCode = "E_SPAWN" | "E_VERSION" | "E_EXIT" | "E_TIMEOUT" | "E_PROTOCOL";
const MESSAGES: Record<OpencodeErrorCode, string> = {
  E_SPAWN: "opencode could not be started",
  E_VERSION: "opencode is not version 2 or newer",
  E_EXIT: "opencode exited with an error",
  E_TIMEOUT: "opencode did not answer in time",
  E_PROTOCOL: "opencode sent an unusable reply",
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
}

export interface RunOptions extends OpencodeOptions {
  /** How long the command may run, in milliseconds. The caller passes the time left of its own deadline. */
  deadlineMs: number;
}

export interface RunResult {
  code: number | null;
  stdout: string;
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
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

/** Collects stdout up to `MAX_OUTPUT_BYTES`. `onOverflow` is called once when the cap is passed. */
function collect(stdout: Readable, onOverflow: () => void): () => string {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let overflowed = false;
  stdout.on("data", (chunk: Buffer | string) => {
    if (overflowed) return;
    const piece = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    bytes += piece.length;
    if (bytes > MAX_OUTPUT_BYTES) { overflowed = true; chunks.length = 0; onOverflow(); return; }
    chunks.push(piece);
  });
  stdout.on("error", () => undefined);
  return () => Buffer.concat(chunks).toString("utf8");
}

/**
 * Runs one `opencode` command and resolves with its exit code and stdout. stderr is drained and
 * discarded, never read. A live child is guarded (`guardChild`) so it cannot outlive Mirante. When the
 * deadline passes, or stdout grows past `MAX_OUTPUT_BYTES`, the child gets SIGTERM, then SIGKILL after
 * one grace period, and the call fails after at most one more: the worst case is `deadlineMs` plus two
 * grace periods. Fails with a fixed `OpencodeError`, or `ProviderUnavailableError` when the program
 * does not exist.
 */
export function runOpencode(options: RunOptions, args: string[]): Promise<RunResult> {
  const graceMs = options.graceMs ?? GRACE_MS;
  return new Promise<RunResult>((resolve, reject) => {
    const child = start(options, args); // A throw here rejects the promise.
    const release = guardChild(child, options.processHook ?? process);
    const timers = new Set<NodeJS.Timeout>();
    let failure: Error | undefined;
    let signalled = false;
    let settled = false;
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      release();
      for (const timer of timers) clearTimeout(timer);
      finish();
    };
    const signal = (name: NodeJS.Signals): void => {
      signalled = true;
      try { child.kill(name); } catch { /* The child may already be gone. */ }
    };
    const stop = (error: Error): void => {
      if (failure) return;
      failure = error;
      signal("SIGTERM");
      timers.add(setTimeout(() => {
        signal("SIGKILL");
        timers.add(setTimeout(() => { settle(() => { reject(error); }); }, graceMs));
      }, graceMs));
    };
    const output = collect(child.stdout, () => { stop(new OpencodeError("E_PROTOCOL")); });
    child.stderr.on("error", () => undefined);
    child.stderr.resume(); // Drained and discarded. stderr can quote input and is never read.
    timers.add(setTimeout(() => { stop(new OpencodeError("E_TIMEOUT")); }, options.deadlineMs));
    // An error after we sent a signal is about the signal, not about starting the child.
    child.once("error", (error) => { if (!signalled) settle(() => { reject(spawnFailure(error)); }); });
    child.once("close", (code) => {
      settle(() => { if (failure) reject(failure); else resolve({ code, stdout: output() }); });
    });
  });
}
