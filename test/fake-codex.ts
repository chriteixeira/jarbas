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

/** One scripted reply: a result, an error object, or no answer at all (the request then waits until the deadline). */
export type Reply = { result: unknown } | { error: unknown } | "none";

/**
 * Answers `initialize`, then each method from `replies` (called with the request's params, undefined when the request had no `params` key). A method
 * the script does not name gets a "method not found" error, so an unexpected call fails the read and shows in `received`.
 */
export function methodServer(replies: Record<string, (params: Message | undefined) => Reply>): FakeChild {
  const child = new FakeChild();
  child.onMessage = (message, self) => {
    if (typeof message.method !== "string" || message.id === undefined) return; // A notification (`initialized`) or a reply.
    if (message.method === "initialize") { self.send({ id: message.id, result: { userAgent: "fake" } }); return; }
    const script = replies[message.method];
    const reply: Reply = script === undefined ? { error: { code: -32601, message: "no such method" } } : script(message.params as Message | undefined);
    if (reply !== "none") self.send({ id: message.id, ...reply });
  };
  return child;
}

/** Text planted in fields Jarbas must never read: if it reaches a result, a page, or an error, the whitelist leaked. */
export const ACCOUNT_JUNK = "junk-SECRET@leak.example";

/** An `account/read` result of a ChatGPT login as upstream sends it, with fields Jarbas must ignore. */
export const CHATGPT_ACCOUNT = {
  account: { type: "chatgpt", email: "name@example.com", planType: "plus", workspaceName: "Workspace name", userId: ACCOUNT_JUNK, accountId: ACCOUNT_JUNK },
  userId: ACCOUNT_JUNK,
  requiresOpenaiAuth: true,
  workspaceRouting: { chatgptAccountId: ACCOUNT_JUNK, backendOrigin: `https://${ACCOUNT_JUNK}`, accountRoutingOverride: "us" },
};

/** An `account/rateLimits/read` result with both windows, as upstream sends it (absent values are null), with fields Jarbas must ignore. */
export const RATE_LIMITS = {
  ordinaryUsageAllowed: true,
  rateLimits: {
    limitId: ACCOUNT_JUNK, limitName: ACCOUNT_JUNK, normalModelSlug: null,
    primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1_796_747_400, note: ACCOUNT_JUNK },
    secondary: { usedPercent: 17, windowDurationMins: 10080, resetsAt: 1_797_066_000 },
    credits: { hasCredits: true, unlimited: false, balance: ACCOUNT_JUNK }, individualLimit: null, spendControlReached: null, planType: "plus", rateLimitReachedType: null,
  },
  rateLimitsByLimitId: { codex: { limitId: ACCOUNT_JUNK, primary: { usedPercent: 99 } } },
  rateLimitResetCredits: { availableCount: 1, credits: [{ id: ACCOUNT_JUNK }] },
  accountId: ACCOUNT_JUNK,
  rateLimitUpsell: { title: ACCOUNT_JUNK },
};

/** A Codex app-server that answers the two account reads with these results (by default a ChatGPT login with both windows). */
export function accountServer(account: Reply = { result: CHATGPT_ACCOUNT }, rateLimits: Reply = { result: RATE_LIMITS }): FakeChild {
  return methodServer({ "account/read": () => account, "account/rateLimits/read": () => rateLimits });
}
