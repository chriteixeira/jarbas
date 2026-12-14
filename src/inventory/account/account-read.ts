import type { Provider } from "../../catalog/catalog.js";
import { hasAccountReader } from "../../providers/account.js";
import type { Account, AccountProvider } from "../../providers/account.js";
import { readClaudeAccount, CLAUDE_WORST_CASE_MS } from "../../providers/claude/account.js";
import type { QueryFn } from "../../providers/claude/account.js";
import type { ClaudeSpawn } from "../../providers/claude/spawn.js";
import { DETECT_TIMEOUT_MS, findCli } from "../../providers/cli-detect.js";
import { readCodexAccount } from "../../providers/codex/account.js";
import { GRACE_MS, WORST_CASE_MS } from "../../providers/codex/app-server.js";
import type { SpawnFn } from "../../providers/codex/app-server.js";
import type { SessionLister } from "../../providers/types.js";
import type { AreaResult } from "../probe.js";

/**
 * What the account read came to: the whitelisted account, or `failed` (the program is missing, did not answer in time, broke the protocol, has no
 * login, or anything else). A failure carries no reason and no text: the page shows one fixed line for all of them. The page does not know which
 * reader produced it.
 */
export type AccountRead = { outcome: "read"; account: Account } | { outcome: "failed" };

/** What the probe reports for the account. `not-checked` is the CLI not being checked in the saved setup: nothing was started. */
export type AccountResult = AreaResult<AccountRead>;

export const ACCOUNT_FAILED: AccountRead = { outcome: "failed" };

/** What the account read needs. */
export interface AccountDeps {
  /** The listers, for their `detect()`: the program started is the absolute path the CLI's lister finds. None means not found. */
  listers: readonly SessionLister[];
  /** The most detection may take, in milliseconds. */
  detectTimeoutMs?: number;
  /** The user's home: the working directory of `claude`. */
  home: string;
  /** Starts `codex app-server` (default: the one spawn module). Tests inject a fake. */
  codexSpawn?: SpawnFn;
  /** The Claude Agent SDK's `query` (default: the real one). Tests inject a fake. */
  claudeQuery?: QueryFn;
  /** Starts `claude` (default: the one spawn module). Tests inject a fake. */
  claudeSpawn?: ClaudeSpawn;
}

type Reader = (program: string, deps: AccountDeps, signal: AbortSignal) => Promise<Account>;

/** One reader per CLI. Each starts only `program`, the path detection found. */
const READERS: Record<AccountProvider, Reader> = {
  "claude-code": (program, deps, signal) => readClaudeAccount({ command: program, home: deps.home, signal, query: deps.claudeQuery, spawnProcess: deps.claudeSpawn }),
  codex: (program, deps, signal) => readCodexAccount({ command: program, spawnProcess: deps.codexSpawn, signal }),
};

/**
 * Each reader's own worst case, its stop included (Codex: the app-server client's deadline and the three waits of its stop sequence; Claude Code:
 * its deadline and the three waits of its stop). A `Record`, as `READERS`: a new CLI with a reader needs its entry here, and both bounds grow with it.
 */
export const READER_WORST_CASE_MS: Record<AccountProvider, number> = { "claude-code": CLAUDE_WORST_CASE_MS, codex: WORST_CASE_MS };

/**
 * The most the account read may take, in milliseconds: finding the program, then the slowest reader's own worst case, and one more wait. Each
 * reader's own deadline ends a slow program first; this bound is the net behind it. A test pins it.
 */
export const ACCOUNT_READ_TIMEOUT_MS = DETECT_TIMEOUT_MS + Math.max(...Object.values(READER_WORST_CASE_MS)) + GRACE_MS;

/**
 * Asks the one CLI in `allowed` (one CLI that `readAccounts` reads, when the setup allows it) for its account, plan, and usage limits: finds the
 * program (nothing is started for that), then runs that CLI's reader. Never rejects: every failure is `ACCOUNT_FAILED`, and its reason is dropped (it
 * could be anything the provider said). Nothing is stored, logged, or printed here: the result goes to the terminal UI's account store, which keeps
 * it in memory until Jarbas quits and shows the email and organisation only on that CLI's overview. `signal` stops it, the child included. Anything
 * but exactly one CLI with a reader is a failure, and nothing is started.
 */
export async function readAccount(allowed: ReadonlySet<Provider>, deps: AccountDeps, signal: AbortSignal): Promise<AccountRead> {
  const [provider] = allowed;
  if (allowed.size !== 1 || provider === undefined || !hasAccountReader(provider)) return ACCOUNT_FAILED;
  try {
    const program = await findCli(deps.listers.find((lister) => lister.provider === provider), deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
    if (signal.aborted || program === undefined) return ACCOUNT_FAILED; // Left before the start: nothing is started.
    return { outcome: "read", account: await READERS[provider](program, deps, signal) };
  } catch {
    return ACCOUNT_FAILED;
  }
}
