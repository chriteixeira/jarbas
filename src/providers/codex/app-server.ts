import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import { ProviderUnavailableError } from "../types.js";
import { spawnCodex } from "./spawn.js";

/** Sent as `clientInfo.version`. A test keeps it equal to the version in package.json. */
export const MIRANTE_VERSION = "0.0.0";
/**
 * `-c features.plugins=false` is mandatory. Without it Codex clones a plugin repository from
 * GitHub and leaves temporary directories in ~/.codex on every start.
 */
export const ARGS = ["app-server", "-c", "features.plugins=false"];
/**
 * Timing rule: the client's whole worst case must stay clearly below the provider budget of the
 * caller (`LISTER_TIMEOUT_MS` in discovery/sync.ts), or the CLI can exit while `codex` still runs.
 * A test derives the relationship from these constants.
 */
export const DEADLINE_MS = 3000;
/** One wait after closing stdin, one after SIGTERM, and one after SIGKILL. */
export const GRACE_MS = 300;
/** The longest a listing can take from start until the child is gone: the deadline, then three waits. */
export const WORST_CASE_MS = DEADLINE_MS + 3 * GRACE_MS;
const MAX_LINE_CHARS = 16 * 1024 * 1024;
const METHOD_NOT_FOUND = -32601;

/** The part of a child process that the client uses. A real child process satisfies it. */
export interface AppServerProcess {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: "error", listener: (error: NodeJS.ErrnoException) => void): unknown;
  once(event: "exit", listener: () => void): unknown;
}
/** Where the exit handler is registered. `process` satisfies it. Injected in tests. */
export interface ExitHook {
  once(event: "exit", listener: () => void): unknown;
  off(event: "exit", listener: () => void): unknown;
}
export type SpawnFn = (command: string, args: string[]) => AppServerProcess;

export type AppServerErrorCode = "E_SPAWN" | "E_EXIT" | "E_TIMEOUT" | "E_SERVER_ERROR" | "E_PROTOCOL" | "E_CLOSED";
const MESSAGES: Record<AppServerErrorCode, string> = {
  E_SPAWN: "codex app-server could not be started",
  E_EXIT: "codex app-server exited before it answered",
  E_TIMEOUT: "codex app-server did not answer in time",
  E_SERVER_ERROR: "codex app-server returned an error",
  E_PROTOCOL: "codex app-server sent an unusable reply",
  E_CLOSED: "codex app-server client was already closed",
};

/**
 * Every message is fixed text chosen by Mirante. Server error text, stderr, and line content
 * can quote conversation content, so they are never put into an error.
 */
export class AppServerError extends Error {
  constructor(readonly code: AppServerErrorCode) {
    super(MESSAGES[code]);
    this.name = "AppServerError";
  }
}

export interface AppServerOptions {
  /** The absolute path of the program to run, as found by detection. Never a bare name. */
  command: string;
  spawnProcess?: SpawnFn;
  /** One deadline for the whole conversation, in milliseconds. */
  deadlineMs?: number;
  /** Each wait while stopping the child: after closing stdin, after SIGTERM, after SIGKILL (tests). */
  graceMs?: number;
  /** Where the synchronous exit handler that kills a live child is registered (default: process). */
  processHook?: ExitHook;
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLine(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined; // Not JSON: ignored, and never echoed.
  }
}

/** A minimal client for `codex app-server`: newline-delimited JSON requests matched by id. */
export class AppServerClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private failure: Error | undefined;
  private exited = false;
  private signalled = false;
  private closing: Promise<void> | undefined;
  private buffer = "";
  /** How much of `buffer` has already been searched for a newline. */
  private scanned = 0;
  private readonly decoder = new StringDecoder("utf8");
  private readonly exitWaiters = new Set<() => void>();
  private readonly deadline: NodeJS.Timeout;
  private readonly graceMs: number;
  private readonly hook: ExitHook;
  /** Runs when Mirante itself exits while the child is alive. Synchronous, because "exit" handlers cannot wait. */
  private readonly killOnExit = (): void => {
    try { this.child.kill("SIGKILL"); } catch { /* The child may already be gone. */ }
  };

  private constructor(private readonly child: AppServerProcess, options: AppServerOptions) {
    this.graceMs = options.graceMs ?? GRACE_MS;
    this.hook = options.processHook ?? process;
    this.hook.once("exit", this.killOnExit);
    this.deadline = setTimeout(() => { this.abort(new AppServerError("E_TIMEOUT")); }, options.deadlineMs ?? DEADLINE_MS);
    child.stdout.on("data", (chunk: Buffer) => { this.receive(this.decoder.write(chunk)); });
    child.stdout.on("error", () => undefined);
    child.stderr.on("error", () => undefined);
    child.stderr.resume(); // Drained and discarded. stderr can quote input and is never read.
    // A write to a dead child fails here. The exit or error event settles pending requests.
    child.stdin.on("error", () => undefined);
    child.once("error", (error) => { this.onSpawnError(error); });
    child.once("exit", () => { this.markExited(); this.fail(new AppServerError("E_EXIT")); });
  }

  /** Starts `codex app-server` from `options.command`. Throws ProviderUnavailableError when that program does not exist. */
  static start(options: AppServerOptions): AppServerClient {
    let child: AppServerProcess;
    try {
      child = (options.spawnProcess ?? spawnCodex)(options.command, [...ARGS]);
    } catch (error) {
      throw isMissing(error) ? new ProviderUnavailableError() : new AppServerError("E_SPAWN");
    }
    return new AppServerClient(child, options);
  }

  /** Sends a request and resolves with its `result`. Rejects on an error reply, exit, the deadline, or a closed client. */
  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.closing) return Promise.reject(new AppServerError("E_CLOSED"));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ id, method, params });
    });
  }

  /** Sends a message that has no reply. */
  notify(method: string): void {
    this.send({ method });
  }

  /** The handshake: `initialize`, then (after its result) the `initialized` notification. */
  async initialize(version: string): Promise<void> {
    await this.request("initialize", { clientInfo: { name: "mirante", version } });
    this.notify("initialized");
  }

  /**
   * Ends stdin, waits for the child to exit, then escalates to SIGTERM and SIGKILL. Always
   * resolves, and may be called more than once. Call it only after the last response has
   * arrived: requests still in flight when stdin closes are dropped by the server. With
   * `graceful` false (after a failure) it does not wait: SIGTERM goes out at once, then SIGKILL.
   * The first call decides which way it goes.
   */
  close(graceful = true): Promise<void> {
    this.closing ??= graceful ? this.shutdown() : this.terminate();
    return this.closing;
  }

  private send(message: Record<string, unknown>): void {
    if (this.closing || this.child.stdin.writableEnded || this.child.stdin.destroyed) return;
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private receive(text: string): void {
    this.buffer += text;
    let start = 0;
    let newline = this.buffer.indexOf("\n", this.scanned); // Only the newly appended text is searched.
    while (newline !== -1) {
      this.handleLine(this.buffer.slice(start, newline));
      start = newline + 1;
      newline = this.buffer.indexOf("\n", start);
    }
    this.buffer = this.buffer.slice(start);
    this.scanned = this.buffer.length;
    if (this.buffer.length > MAX_LINE_CHARS) { this.buffer = ""; this.scanned = 0; this.abort(new AppServerError("E_PROTOCOL")); }
  }

  private handleLine(line: string): void {
    const message = parseLine(line);
    if (!message) return;
    const hasId = typeof message.id === "number" || typeof message.id === "string";
    if (typeof message.method === "string") {
      // A server request needs an answer or it waits for one. A notification has no id and is ignored.
      if (hasId) this.send({ id: message.id, error: { code: METHOD_NOT_FOUND, message: "Not supported by this client" } });
      return;
    }
    if (typeof message.id === "number") this.settle(message.id, message);
  }

  private settle(id: number, message: Record<string, unknown>): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    if (message.error !== undefined && message.error !== null) waiting.reject(new AppServerError("E_SERVER_ERROR"));
    else waiting.resolve(message.result);
  }

  private fail(error: Error): void {
    this.failure ??= error;
    for (const waiting of this.pending.values()) waiting.reject(this.failure);
    this.pending.clear();
  }

  /** A failure that ends the conversation: pending requests fail and the child is stopped without waiting politely. */
  private abort(error: Error): void {
    this.fail(error);
    void this.close(false);
  }

  private onSpawnError(error: NodeJS.ErrnoException): void {
    // An error after we sent a signal is about the signal, not about starting the child.
    if (!this.signalled) this.markExited();
    this.fail(isMissing(error) ? new ProviderUnavailableError() : new AppServerError("E_SPAWN"));
  }

  private markExited(): void {
    this.exited = true;
    this.hook.off("exit", this.killOnExit); // The child is gone, so nothing is left to kill.
    for (const wake of this.exitWaiters) wake();
    this.exitWaiters.clear();
  }

  /** True when the child exited within `milliseconds`. */
  private waitForExit(milliseconds: number): Promise<boolean> {
    if (this.exited) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const wake = (): void => { clearTimeout(timer); resolve(true); };
      const timer = setTimeout(() => { this.exitWaiters.delete(wake); resolve(false); }, milliseconds);
      this.exitWaiters.add(wake);
    });
  }

  private signal(signal: NodeJS.Signals): void {
    this.signalled = true;
    try { this.child.kill(signal); } catch { /* The child may already be gone. */ }
  }

  private async shutdown(): Promise<void> {
    clearTimeout(this.deadline);
    if (this.exited) return;
    try { this.child.stdin.end(); } catch { /* Already closed. */ }
    if (await this.waitForExit(this.graceMs)) return;
    this.signal("SIGTERM");
    if (await this.waitForExit(this.graceMs)) return;
    this.signal("SIGKILL");
    await this.waitForExit(this.graceMs);
  }

  /** After a failure: no polite wait. SIGTERM now, SIGKILL after one grace period. */
  private async terminate(): Promise<void> {
    clearTimeout(this.deadline);
    if (this.exited) return;
    try { this.child.stdin.end(); } catch { /* Already closed. */ }
    this.signal("SIGTERM");
    if (await this.waitForExit(this.graceMs)) return;
    this.signal("SIGKILL");
    await this.waitForExit(this.graceMs);
  }
}

function isMissing(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

/** Runs `use` against a started client and always closes it. A failure stops the child at once. */
export async function withAppServer<T>(options: AppServerOptions, use: (client: AppServerClient) => Promise<T>): Promise<T> {
  const client = AppServerClient.start(options);
  try {
    const value = await use(client);
    await client.close();
    return value;
  } catch (error) {
    await client.close(false);
    throw error;
  }
}
