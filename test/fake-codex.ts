import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { AppServerProcess, SpawnFn } from "../src/providers/codex/app-server.js";

export type Message = Record<string, unknown>;

/**
 * A scripted stand-in for `codex app-server`: PassThrough streams and an EventEmitter. Nothing is
 * spawned. `onMessage` sees every line the client writes, already parsed.
 */
export class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly received: Message[] = [];
  readonly signals: NodeJS.Signals[] = [];
  /** Signals the child ignores. Empty means it dies on the first one. */
  ignored = new Set<NodeJS.Signals>();
  /** When true the child exits as soon as its stdin ends, like the real server. */
  exitOnStdinEnd = true;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  onMessage: (message: Message, child: FakeChild) => void = () => undefined;
  private pendingText = "";

  constructor() {
    super();
    this.stdin.on("data", (chunk: Buffer) => { this.read(chunk.toString("utf8")); });
    this.stdin.on("end", () => { if (this.exitOnStdinEnd) setImmediate(() => { this.exit(0); }); });
  }

  private read(text: string): void {
    this.pendingText += text;
    const lines = this.pendingText.split("\n");
    this.pendingText = lines.pop() ?? "";
    for (const line of lines) {
      const message = JSON.parse(line) as Message;
      this.received.push(message);
      this.onMessage(message, this);
    }
  }

  send(message: unknown): void { this.stdout.write(`${JSON.stringify(message)}\n`); }
  sendRaw(text: string): void { this.stdout.write(text); }
  exit(code: number | null): void {
    if (this.exitCode !== null) return;
    this.exitCode = code ?? 1;
    this.emit("exit", code, null);
  }

  kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
    this.signals.push(signal);
    if (!this.ignored.has(signal)) setImmediate(() => { this.exit(null); });
    return true;
  }

  asProcess(): AppServerProcess { return this as unknown as AppServerProcess; }
}

/** A spawn function that hands out the given children in order and records every call. */
export function fakeSpawn(...children: FakeChild[]): { spawnProcess: SpawnFn; calls: { command: string; args: string[] }[] } {
  const calls: { command: string; args: string[] }[] = [];
  const queue = [...children];
  const spawnProcess: SpawnFn = (command, args) => {
    calls.push({ command, args });
    const next = queue.shift();
    if (!next) throw new Error("no fake child left");
    return next.asProcess();
  };
  return { spawnProcess, calls };
}

/** Answers `initialize` and each `thread/list` call from `pages`, which is called with the request params. */
export function scriptedServer(pages: (params: Message, call: number) => Message): FakeChild {
  const child = new FakeChild();
  let calls = 0;
  child.onMessage = (message, self) => {
    if (message.method === "initialize") self.send({ id: message.id, result: { userAgent: "fake" } });
    if (message.method === "thread/list") self.send({ id: message.id, result: pages(message.params as Message, calls++) });
  };
  return child;
}
