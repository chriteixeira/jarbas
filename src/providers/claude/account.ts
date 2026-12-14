import path from "node:path";
import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { Options, Query, SDKUserMessage, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { guardChild } from "../../process/child-guard.js";
import type { GuardHook } from "../../process/child-guard.js";
import { TIMED_OUT, raceTimeout, within } from "../../process/within.js";
import { planText, usedPercent, visibleText } from "../account.js";
import type { Account, LimitModel, UsageWindow } from "../account.js";
import { spawnClaude } from "./spawn.js";
import type { ClaudeProcess, ClaudeSpawn } from "./spawn.js";

/**
 * How long the account read may take from the start of `claude` to the last answer, in milliseconds. Claude Code starts its whole runtime and loads
 * the login before it answers the first control request, and the usage request then goes to Anthropic over the network, so it gets more than the
 * 3 seconds of the Codex app-server. Past it the read fails and the child is stopped.
 */
export const CLAUDE_ACCOUNT_DEADLINE_MS = 5000;
/** One wait after the query is closed (on success), one after SIGTERM, and one after SIGKILL. */
export const CLAUDE_GRACE_MS = 300;
/** The most a read takes, the stop included: the deadline and the three waits. `ACCOUNT_READ_TIMEOUT_MS` is built on it; a test pins both. */
export const CLAUDE_WORST_CASE_MS = CLAUDE_ACCOUNT_DEADLINE_MS + 3 * CLAUDE_GRACE_MS;

/** The usage method's name. EXPERIMENTAL in the SDK: it may change or go in any release, and the read then fails (the page shows its one alert). */
const USAGE = "usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET";

/** The part of a running SDK query that the account read uses. Nothing else of it is called: no prompt, no model, no other control request. */
export type AccountQuery = Pick<Query, "accountInfo" | typeof USAGE | "close">;

/** The SDK's `query` as the account read calls it: a streaming input (that never yields) and the options. Tests inject a fake. */
export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => AccountQuery;

/** The one failure of the read, with a fixed text: the reason is dropped, because the SDK's and Claude Code's errors can quote anything. */
export class ClaudeAccountError extends Error {
  constructor() {
    super("the Claude Code account could not be read");
    this.name = "ClaudeAccountError";
  }
}

export interface ClaudeAccountOptions {
  /** The absolute path of `claude` that detection found. Nothing else is ever started. */
  command: string;
  /** The working directory of `claude`: the user's home, never the directory Jarbas runs in. Absolute. */
  home: string;
  /** Stops the read and the child (the page was left). */
  signal: AbortSignal;
  /** The SDK's `query` (default: the real one). */
  query?: QueryFn;
  /** Starts `claude` (default: the one spawn module). */
  spawnProcess?: ClaudeSpawn;
  /** Overrides `CLAUDE_ACCOUNT_DEADLINE_MS` (tests). */
  deadlineMs?: number;
  /** Overrides `CLAUDE_GRACE_MS` (tests). */
  graceMs?: number;
  /** Where the handlers that kill a live child (exit, SIGHUP, SIGTERM) are registered (default: process). */
  processHook?: GuardHook;
}

/**
 * The options of the query, each for isolation. The SDK starts `claude` through `spawnClaudeCodeProcess` only (Jarbas's spawn module), with the
 * path detection found. No settings file is loaded (`settingSources: []`: no user or project hooks, plugins, permissions, or CLAUDE.md), no MCP
 * server but the ones given, and none is given (`strictMcpConfig`), no transcript is written (`persistSession: false`), no built-in tool exists
 * (`tools: []`), and the strictest permission mode that still lets the control requests answer (`dontAsk`: whatever is not pre-approved is denied,
 * and nothing is). No `hooks`, `plugins`, `mcpServers`, `agents`, `allowedTools`, `canUseTool`, or `env`: the SDK then starts `claude` with Jarbas's
 * environment and a few changes of its own (it sets `CLAUDE_CODE_ENTRYPOINT` when that is unset, removes `NODE_OPTIONS`, removes `DEBUG` unless
 * `DEBUG_CLAUDE_AGENT_SDK` is on, and sets `BUN_ENABLE_CRASH_REPORTING=0` unless a Bun crash report variable has a value).
 * No `stderr` callback: the spawn module does not open stderr, so there is nothing to drop.
 */
export function accountQueryOptions(command: string, home: string, abortController: AbortController, spawnProcess: (options: SpawnOptions) => ClaudeProcess): Options {
  return {
    pathToClaudeCodeExecutable: command,
    spawnClaudeCodeProcess: spawnProcess,
    cwd: home,
    abortController,
    settingSources: [],
    strictMcpConfig: true,
    persistSession: false,
    tools: [],
    permissionMode: "dontAsk",
  };
}

/**
 * The streaming input of the query: it never yields a message, so no prompt is ever sent and no model is called. It ends only when `release` is
 * called: the SDK closes `claude`'s stdin when its input ends, and `claude` could then exit before it answers.
 */
function silentInput(): { input: AsyncIterable<SDKUserMessage>; release: () => void } {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  async function* input(): AsyncGenerator<SDKUserMessage, void> {
    await released;
  }
  return { input: input(), release };
}

/** The one child of a read: started at most once, only as the detected program, guarded while it lives, and stopped by `stop`. */
interface ChildSlot {
  start(options: SpawnOptions): ClaudeProcess;
  stop(graceful: boolean): Promise<void>;
}

function childSlot(command: string, home: string, spawn: ClaudeSpawn, graceMs: number, hook: GuardHook): ChildSlot {
  let child: ClaudeProcess | undefined;
  let release = (): void => undefined;
  let ended = false;
  let signalled = false;
  let markEnded = (): void => undefined;
  const exited = new Promise<void>((resolve) => { markEnded = () => { ended = true; release(); resolve(); }; });
  const signal = (name: NodeJS.Signals): void => {
    signalled = true;
    try { child?.kill(name); } catch { /* The child may already be gone. */ }
  };
  const wait = (): Promise<void> => within(() => exited, graceMs).then(() => undefined);
  return {
    start(options) {
      // The SDK swaps the command for a JavaScript runtime when the path ends in `.js`, and a second start would be a second child: neither is ours.
      if (child !== undefined || options.command !== command) throw new ClaudeAccountError();
      const started = spawn(command, options.args, home, options.env);
      child = started;
      release = guardChild(started, hook);
      started.once("exit", () => { markEnded(); });
      // `on`, not `once`: a second error event with no listener would throw, under Ink too. An error after a signal is about the signal.
      started.on("error", () => { if (!signalled) markEnded(); });
      return started;
    },
    async stop(graceful) {
      if (child === undefined) return;
      if (graceful) await wait(); // The query is closed: `claude` saw its stdin end and may exit on its own.
      if (ended) return;
      signal("SIGTERM");
      await wait();
      if (ended) return;
      signal("SIGKILL");
      await wait(); // Still alive after this: the guard stays until it exits.
    },
  };
}

/** A field that is absent, null, or of the wrong type reads as undefined, so one odd field never fails the reply. */
const loose = <T extends z.ZodType>(schema: T) => schema.nullish().catch(undefined);

/** `accountInfo()`: only these five fields are read. `tokenSource` and everything else are ignored. */
const accountInfoSchema = z.object({
  email: loose(z.string()),
  organization: loose(z.string()),
  subscriptionType: loose(z.string()),
  apiKeySource: loose(z.string()),
  apiProvider: loose(z.string()),
});

/** One window of the usage reply: only the share used (0..100 in the SDK's types) and the reset time (ISO 8601 text). No share used is no window. */
const windowSchema = z.object({
  utilization: z.number(),
  resets_at: loose(z.string().max(64)),
});

/** The usage reply: only these three fields are read. `session`, `behaviors`, and everything else are ignored. */
const usageSchema = z.object({
  subscription_type: loose(z.string()),
  rate_limits_available: z.boolean(),
  rate_limits: loose(z.object({
    five_hour: z.unknown().optional(),
    seven_day: z.unknown().optional(),
    seven_day_opus: z.unknown().optional(),
    seven_day_sonnet: z.unknown().optional(),
  })),
});

type RateLimits = NonNullable<z.infer<typeof usageSchema>["rate_limits"]>;

const FIVE_HOURS = 5 * 60;
const ONE_WEEK = 7 * 24 * 60;

/**
 * The windows shown, in this order, with the length and model that name them on the page (`5-hour`, `Weekly`, `Weekly Opus`, `Weekly Sonnet`).
 * `seven_day_oauth_apps`, `model_scoped` (its label is server text), and `extra_usage` (credits, no reset) are never read.
 */
const WINDOWS: readonly [keyof RateLimits, number, LimitModel | undefined][] = [
  ["five_hour", FIVE_HOURS, undefined],
  ["seven_day", ONE_WEEK, undefined],
  ["seven_day_opus", ONE_WEEK, "opus"],
  ["seven_day_sonnet", ONE_WEEK, "sonnet"],
];

/** The ISO reset time as Unix seconds, or undefined when it is absent or not a date after 1970. The text itself is never kept. */
function resetSeconds(text: string | null | undefined): number | undefined {
  if (text === null || text === undefined) return undefined;
  const milliseconds = Date.parse(text);
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return undefined;
  return Math.floor(milliseconds / 1000);
}

/** One window, built from scratch, or undefined when it is absent or unusable. */
function usageWindow(value: unknown, minutes: number, model: LimitModel | undefined): UsageWindow | undefined {
  const parsed = windowSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const reset = resetSeconds(parsed.data.resets_at);
  return {
    usedPercent: usedPercent(parsed.data.utilization),
    windowDurationMins: minutes,
    ...(reset === undefined ? {} : { resetsAt: reset }),
    ...(model === undefined ? {} : { model }),
  };
}

function usageWindows(limits: RateLimits | null | undefined): UsageWindow[] | undefined {
  if (limits === null || limits === undefined) return undefined;
  const windows = WINDOWS.map(([key, minutes, model]) => usageWindow(limits[key], minutes, model)).filter((window) => window !== undefined);
  return windows.length === 0 ? undefined : windows;
}

/** The API key sources of the SDK's `ApiKeySource` type that mean an API key pays. `none` and `oauth` do not; an unknown text is not trusted. */
const API_KEY_SOURCES: ReadonlySet<string> = new Set(["ANTHROPIC_API_KEY", "apiKeyHelper", "/login managed key", "user", "project", "org", "temporary"]);

const isApiKey = (source: string | null | undefined): boolean => source !== null && source !== undefined && API_KEY_SOURCES.has(source);

type AccountInfoFields = z.infer<typeof accountInfoSchema>;

/** A login through a cloud provider or a gateway, decided from `apiProvider` alone: no usage is asked for. Undefined for Anthropic's own API. */
function cloudAccount(info: AccountInfoFields): Account | undefined {
  const provider = info.apiProvider;
  if (provider === undefined || provider === null || provider === "firstParty") return undefined;
  if (provider === "bedrock") return { type: "kind", kind: "amazonBedrock" };
  if (provider === "vertex") return { type: "kind", kind: "googleVertex" };
  // Foundry, the other cloud and gateway logins, and any value this version does not know: no fixed text, the email when there is one.
  const email = visibleText(info.email);
  return { type: "other", ...(email === undefined ? {} : { email }) };
}

/**
 * The account of a login on Anthropic's own API, from `accountInfo()` and the usage reply. An API key with no plan limits is a kind; a subscription
 * has its email, organisation, plan, and the windows (none when `rate_limits_available` is false, which is quiet); a login with no plan and no key
 * but an email shows the email. No login at all (nothing of these) throws: the page shows the alert.
 */
function firstPartyAccount(info: AccountInfoFields, usage: z.infer<typeof usageSchema>): Account {
  // An API key pays, and no plan limits apply (the types say `rate_limits_available` is false then): a plan left from an older login is not shown.
  if (!usage.rate_limits_available && isApiKey(info.apiKeySource)) return { type: "kind", kind: "apiKey" };
  const email = visibleText(info.email);
  const organization = visibleText(info.organization);
  const plan = planText(usage.subscription_type ?? info.subscriptionType);
  const limits = usage.rate_limits_available ? usageWindows(usage.rate_limits) : undefined;
  if (plan !== undefined || limits !== undefined) {
    return {
      type: "subscription",
      service: "claude",
      ...(email === undefined ? {} : { email }),
      ...(organization === undefined ? {} : { organization }),
      ...(plan === undefined ? {} : { plan }),
      ...(limits === undefined ? {} : { limits }),
    };
  }
  if (email !== undefined) return { type: "other", email };
  throw new ClaudeAccountError(); // Not logged in.
}

/**
 * The two questions: `accountInfo()` (the answer to the SDK's initialize request, which needs no message), then, for Anthropic's own API only, the
 * usage. `isDone` is checked before the second question, so a late first answer after the deadline asks nothing more.
 */
async function ask(query: AccountQuery, isDone: () => boolean): Promise<Account> {
  const info = accountInfoSchema.safeParse(await query.accountInfo());
  if (!info.success) throw new ClaudeAccountError();
  const cloud = cloudAccount(info.data);
  if (cloud !== undefined) return cloud;
  if (isDone()) throw new ClaudeAccountError();
  // `skipBehaviors: true`, always: without it Claude Code scans the local transcripts of every session on this machine to fill `behaviors`.
  const usage = usageSchema.safeParse(await query[USAGE]({ skipBehaviors: true }));
  if (!usage.success) throw new ClaudeAccountError();
  return firstPartyAccount(info.data, usage.data);
}

/** Rejects when `signal` is aborted (the page was left). */
function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(new ClaudeAccountError());
    else signal.addEventListener("abort", () => { reject(new ClaudeAccountError()); }, { once: true });
  });
}

/**
 * True when `DEBUG_CLAUDE_AGENT_SDK` is set. The SDK reads it from `process.env` itself, not from an option: it then writes to stderr (while Ink is
 * mounted) and logs what it starts, the detected `claude` path included, to a debug file. The read is refused before the SDK is called; the variable
 * is left as it is.
 */
const sdkDebugSet = (): boolean => process.env.DEBUG_CLAUDE_AGENT_SDK !== undefined;

/**
 * Asks the `claude` that detection found for the account, plan, and usage limits through the Claude Agent SDK, with no prompt and no model call:
 * a streaming query whose input never yields, `accountInfo()`, and the SDK's experimental usage method with `skipBehaviors: true`. Nothing else is
 * asked. Resolves with a whitelisted copy that lives only in memory; rejects with `ClaudeAccountError` (fixed text) on any failure, the deadline,
 * or an abort. However it ends, the query is closed and the child is stopped: after a success `claude` gets one wait to exit on its own, after a
 * failure SIGTERM goes out at once; then SIGKILL. The worst case is `CLAUDE_WORST_CASE_MS`. With `DEBUG_CLAUDE_AGENT_SDK` set it fails at once and
 * calls nothing (`sdkDebugSet`).
 */
export async function readClaudeAccount(options: ClaudeAccountOptions): Promise<Account> {
  if (!path.isAbsolute(options.command) || !path.isAbsolute(options.home) || options.signal.aborted || sdkDebugSet()) throw new ClaudeAccountError();
  const graceMs = options.graceMs ?? CLAUDE_GRACE_MS;
  const slot = childSlot(options.command, options.home, options.spawnProcess ?? spawnClaude, graceMs, options.processHook ?? process);
  const controller = new AbortController();
  const { input, release } = silentInput();
  let done = false;
  let succeeded = false;
  let query: AccountQuery | undefined;
  try {
    const started = (options.query ?? sdkQuery)({ prompt: input, options: accountQueryOptions(options.command, options.home, controller, (spawnOptions) => slot.start(spawnOptions)) });
    query = started;
    const answer = await raceTimeout(() => Promise.race([ask(started, () => done), rejectOnAbort(options.signal)]), options.deadlineMs ?? CLAUDE_ACCOUNT_DEADLINE_MS);
    if (answer === TIMED_OUT) throw new ClaudeAccountError();
    succeeded = true;
    return answer;
  } catch {
    throw new ClaudeAccountError(); // The reason is dropped: it can quote what Claude Code or the SDK said.
  } finally {
    done = true;
    if (!succeeded) controller.abort();
    try { query?.close(); } catch { /* Already closed. */ }
    release();
    await slot.stop(succeeded);
  }
}
