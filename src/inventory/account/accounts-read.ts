import type { Provider } from "../../catalog/catalog.js";
import { ACCOUNT_PROVIDERS } from "../../providers/account.js";
import type { AccountProvider } from "../../providers/account.js";
import { CLAUDE_WORST_CASE_MS } from "../../providers/claude/account.js";
import { DETECT_TIMEOUT_MS } from "../../providers/cli-detect.js";
import { GRACE_MS, WORST_CASE_MS } from "../../providers/codex/app-server.js";
import { readAccount } from "./account-read.js";
import type { AccountDeps, AccountResult } from "./account-read.js";

/** The result of each CLI that was read or refused. A CLI with no reader (OpenCode), or one not reached before an abort, is absent. */
export type AccountsByProvider = Partial<Record<AccountProvider, AccountResult>>;

/** Whether the account of `provider` may be read. Today `allows(setup, "account", provider)` on a fresh config read; the caller decides. */
export type AccountGate = (provider: AccountProvider) => boolean;

/** Told each CLI's result as soon as it is in, so a page can draw one CLI while the next is still read. */
export type OnAccount = (provider: AccountProvider, result: AccountResult) => void;

/** Each reader's own worst case, its stop included. A `Record`: a new CLI with a reader needs its entry here, and the bound grows with it. */
const READER_WORST_CASE_MS: Record<AccountProvider, number> = { "claude-code": CLAUDE_WORST_CASE_MS, codex: WORST_CASE_MS };

/**
 * The most the whole sequence may take, in milliseconds: the reads run one after the other, so it is the sum, for each CLI with a reader, of finding
 * the program and that reader's own worst case, and one more wait. Each reader's own deadline ends a slow program first; this bound is the net
 * behind it, for the caller to enforce (by aborting the signal). A test pins it.
 */
export const ACCOUNTS_READ_TIMEOUT_MS = ACCOUNT_PROVIDERS.reduce((total, provider) => total + DETECT_TIMEOUT_MS + READER_WORST_CASE_MS[provider], GRACE_MS);

/** One CLI's result: `not-checked` when the gate refuses it (nothing is started), else the single account read as it is. */
async function readOne(provider: AccountProvider, gate: AccountGate, deps: AccountDeps, signal: AbortSignal): Promise<AccountResult> {
  if (!gate(provider)) return { state: "not-checked" };
  return { state: "read", ...(await readAccount(new Set([provider]), deps, signal)) };
}

/**
 * Reads the accounts of the CLIs in `providers` that have a reader, one after the other and never two children at once, in `ACCOUNT_PROVIDERS`
 * order (Claude Code first) whatever the order given. Each goes through the gate, then the single read (`readAccount`: detection, then the CLI's
 * reader), so a failure is `failed` with no reason and never stops the next CLI. Never rejects. Nothing is stored, logged, or printed here.
 * Aborting `signal` stops the running child and starts no further one; a result that comes after the abort is dropped, not reported.
 */
export async function readAccounts(providers: readonly Provider[], gate: AccountGate, deps: AccountDeps, signal: AbortSignal, onResult?: OnAccount): Promise<AccountsByProvider> {
  const results: AccountsByProvider = {};
  for (const provider of ACCOUNT_PROVIDERS.filter((candidate) => providers.includes(candidate))) {
    if (signal.aborted) break;
    const result = await readOne(provider, gate, deps, signal);
    if (signal.aborted) break;
    results[provider] = result;
    try { onResult?.(provider, result); } catch { /* A throwing listener does not stop the next read. */ }
  }
  return results;
}
