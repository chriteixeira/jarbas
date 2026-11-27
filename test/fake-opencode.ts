import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { OpencodeProcess, SpawnFn } from "../src/providers/opencode/run.js";

/**
 * A scripted stand-in for the `opencode` program: PassThrough streams and an EventEmitter. Nothing is
 * spawned. It ends like the real one: stdout ends, then `exit` and `close` are emitted with the exit code.
 * With `holdStreams` it ends like a child whose grandchild keeps the pipes open: `exit` is emitted, but
 * stdout never ends and `close` never comes.
 */
export class FakeOpencodeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly signals: NodeJS.Signals[] = [];
  /** Signals the child ignores. Empty means it dies on the first one. */
  ignored = new Set<NodeJS.Signals>();
  exitCode: number | null | undefined;
  /** When true the pipes stay open after the child exits, like a grandchild holding them. */
  holdStreams = false;

  /** Ends the child: stdout ends first, then `exit` and `close` follow on the next turn so every data event has been read. */
  exit(code: number | null): void {
    if (this.exitCode !== undefined) return;
    this.exitCode = code;
    if (!this.holdStreams) this.stdout.end();
    setImmediate(() => {
      this.emit("exit", code, null);
      if (!this.holdStreams) this.emit("close", code);
    });
  }

  kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
    this.signals.push(signal);
    if (!this.ignored.has(signal)) this.exit(null);
    return true;
  }

  asProcess(): OpencodeProcess { return this as unknown as OpencodeProcess; }
}

/** What one scripted call does. Unset fields mean: print nothing, exit 0. */
export interface Reply {
  stdout?: string | Buffer;
  /** Written to stderr. A test uses it to prove that it never reaches an error or a result. */
  stderr?: string;
  code?: number;
  /** The child never exits by itself: only a signal ends it. */
  hang?: boolean;
  /** With `hang`: the child also ignores SIGTERM. */
  ignoreTerm?: boolean;
  /** The child exits, but its pipes stay open (a grandchild holds them): `exit` comes, stdout never ends, `close` never comes. */
  holdStreams?: boolean;
  /** An asynchronous `error` event instead of an exit (ENOEXEC from a placeholder script, for one). */
  error?: NodeJS.ErrnoException;
  /** With `error`: a second `error` event follows. */
  secondError?: NodeJS.ErrnoException;
  /** The spawn call itself throws (ENOENT when the file went away). */
  throws?: NodeJS.ErrnoException;
}

export interface SpawnCall {
  command: string;
  args: string[];
}

export function errnoError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`spawn ${code}`), { code });
}

function play(child: FakeOpencodeChild, reply: Reply): void {
  if (reply.stderr !== undefined) child.stderr.write(reply.stderr);
  if (reply.stdout !== undefined) child.stdout.write(reply.stdout);
  if (reply.holdStreams) child.holdStreams = true;
  if (reply.error) {
    setImmediate(() => { child.emit("error", reply.error); if (reply.secondError) child.emit("error", reply.secondError); });
    return;
  }
  if (reply.hang) { if (reply.ignoreTerm) child.ignored.add("SIGTERM"); return; }
  setImmediate(() => { child.exit(reply.code ?? 0); });
}

/**
 * A spawn function that answers each call from `handler` (given the argument array and the call number,
 * from 0), records every call, and keeps every child it made.
 */
export function scriptedOpencode(handler: (args: string[], call: number) => Reply): { spawnProcess: SpawnFn; calls: SpawnCall[]; children: FakeOpencodeChild[] } {
  const calls: SpawnCall[] = [];
  const children: FakeOpencodeChild[] = [];
  const spawnProcess: SpawnFn = (command, args) => {
    const reply = handler(args, calls.length);
    calls.push({ command, args });
    if (reply.throws) throw reply.throws;
    const child = new FakeOpencodeChild();
    children.push(child);
    play(child, reply);
    return child.asProcess();
  };
  return { spawnProcess, calls, children };
}

export const V2 = "opencode v2.4.2\n";
export const V1 = "1.19.6\n";

export function isVersion(args: string[]): boolean {
  return args.length === 1 && args[0] === "--version";
}

/** The JSON of one OpenCode session as `api session.list` prints it, with the fields Mirante ignores included. */
export function sessionJson(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, projectID: "7f86", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1_795_728_882_140, updated: 1_795_728_887_431 }, title: `Title of ${id}`, location: { directory: "/work/app" },
    metadata: { secret: "do not keep" }, ...overrides,
  };
}

export function pageJson(data: unknown[], next: string | null | undefined = null): string {
  return JSON.stringify({ data, cursor: { previous: null, next } });
}
