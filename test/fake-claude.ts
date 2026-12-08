import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AccountQuery, QueryFn } from "../src/providers/claude/account.js";
import type { ClaudeSpawn } from "../src/providers/claude/spawn.js";
import { FakeChild } from "./fake-codex.js";

/** A text that must never reach the UI data: it stands for every field the reader must ignore. */
export const CLAUDE_JUNK = "SENTINEL-claude-junk";

/** What a subscription login's `accountInfo()` answers, with junk in the fields the reader must not read. */
export const CLAUDE_INFO = {
  email: "name@example.com", organization: "Org name", subscriptionType: "max", tokenSource: CLAUDE_JUNK, apiKeySource: "none", apiProvider: "firstParty",
  uuid: CLAUDE_JUNK,
};

/** ISO reset times, as the SDK's types say they come. */
export const RESET_5H = "2026-12-08T16:30:00.000Z";
export const RESET_WEEK = "2026-12-12T09:00:00Z";

/** What the usage method answers for a subscription with every window, with junk in the fields the reader must not read. */
export const CLAUDE_USAGE = {
  session: { total_cost_usd: 1.5, total_api_duration_ms: 1, total_duration_ms: 1, total_lines_added: 1, total_lines_removed: 1, model_usage: { [CLAUDE_JUNK]: {} } },
  subscription_type: "max",
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 42.4, resets_at: RESET_5H, note: CLAUDE_JUNK },
    seven_day: { utilization: 17, resets_at: RESET_WEEK },
    seven_day_oauth_apps: { utilization: 3, resets_at: RESET_WEEK, label: CLAUDE_JUNK },
    seven_day_opus: { utilization: 81, resets_at: RESET_WEEK },
    seven_day_sonnet: { utilization: 96, resets_at: null },
    model_scoped: [{ display_name: CLAUDE_JUNK, utilization: 50, resets_at: RESET_WEEK }],
    extra_usage: { is_enabled: true, monthly_limit: 100, used_credits: 50, utilization: 50, currency: CLAUDE_JUNK },
  },
  behaviors: { day: { request_count: 1, session_count: 1, behaviors: [{ key: CLAUDE_JUNK }] } },
};

/** One scripted answer of the fake query: a value, a rejection, or no answer at all (it waits until the read gives up). */
export type Answer = { value: unknown } | { error: Error } | "none";

export interface ClaudeScript {
  accountInfo?: Answer;
  /** The usage method's answer; `missing` leaves the method out, as an SDK without it would. */
  usage?: Answer | "missing";
  /** The command the fake SDK passes to `spawnClaudeCodeProcess` (default: `pathToClaudeCodeExecutable`, as the SDK does for a native program). */
  command?: (options: Options) => string;
}

const USAGE = "usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET";

function answer(script: Answer): Promise<unknown> {
  if (script === "none") return new Promise(() => undefined);
  if ("error" in script) return Promise.reject(script.error);
  return Promise.resolve(script.value);
}

/** What the fake SDK saw: the options of each `query()`, the messages read from the input, the usage calls, and the closes. */
export interface ClaudeRecord {
  options: Options[];
  yielded: unknown[];
  /** True once the input stream ended (the SDK would close `claude`'s stdin then). */
  inputEnded: boolean;
  /** Whether the input was still open when the usage method was called. */
  inputOpenAtUsage: boolean[];
  usageCalls: unknown[];
  accountInfoCalls: number;
  closes: number;
  /** The arguments of `spawnClaudeCodeProcess`, and the arguments the spawn got from it. */
  spawned: { command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }[];
}

/**
 * A stand-in for the Claude Agent SDK's `query()`: nothing real is started. Like the SDK it calls `spawnClaudeCodeProcess` at once (a throw there
 * makes `accountInfo()` reject), reads the input stream (recording every message, which must be none), and answers `accountInfo()` and the usage
 * method from the script. `close()` ends the child's stdin, as the SDK's close does, and the fake child exits then unless told not to.
 */
export function fakeClaude(script: ClaudeScript = {}, child: FakeChild = new FakeChild()) {
  const record: ClaudeRecord = { options: [], yielded: [], inputEnded: false, inputOpenAtUsage: [], usageCalls: [], accountInfoCalls: 0, closes: 0, spawned: [] };
  const spawnProcess: ClaudeSpawn = (command, args, cwd, env) => {
    record.spawned.push({ command, args, cwd, env });
    return child.asProcess() as unknown as ReturnType<ClaudeSpawn>;
  };
  const query: QueryFn = ({ prompt, options }) => {
    record.options.push(options);
    let started: Promise<void> = Promise.resolve();
    try {
      const command = script.command?.(options) ?? options.pathToClaudeCodeExecutable ?? "";
      options.spawnClaudeCodeProcess?.({ command, args: ["--output-format", "stream-json", "--input-format", "stream-json"], cwd: options.cwd, env: { FAKE_ENV: "1" }, signal: new AbortController().signal });
    } catch (error) {
      started = Promise.reject(error as Error);
      started.catch(() => undefined);
    }
    void (async () => {
      for await (const message of prompt) record.yielded.push(message);
      record.inputEnded = true;
    })();
    const fake = {
      accountInfo: () => { record.accountInfoCalls += 1; return started.then(() => answer(script.accountInfo ?? { value: CLAUDE_INFO })); },
      close: () => { record.closes += 1; child.stdin.end(); },
      ...(script.usage === "missing" ? {} : {
        [USAGE]: (opts: unknown) => {
          record.usageCalls.push(opts);
          record.inputOpenAtUsage.push(!record.inputEnded);
          return answer(script.usage === undefined || script.usage === "missing" ? { value: CLAUDE_USAGE } : script.usage);
        },
      }),
    };
    return fake as unknown as AccountQuery;
  };
  return { query, spawnProcess, record, child };
}
