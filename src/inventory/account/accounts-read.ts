import type { Provider } from "../../catalog/catalog.js";
import { ACCOUNT_PROVIDERS } from "../../providers/account.js";
import type { AccountProvider } from "../../providers/account.js";
import { CLAUDE_GRACE_MS, CLAUDE_WORST_CASE_MS } from "../../providers/claude/account.js";
import { DETECT_TIMEOUT_MS } from "../../providers/cli-detect.js";
import { GRACE_MS, WORST_CASE_MS } from "../../providers/codex/app-server.js";
import { ACCOUNT_FAILED, readAccount } from "./account-read.js";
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

/**
 * The account reads of the terminal UI, all through one store (`useAccounts`): without `only`, every CLI with a reader that the saved setup allows Show
 * usage limits for (`limits`); with `only`, that one CLI's overview (`account`: the CLI checked). The setup is read from the config at the start of every
 * read. Each CLI's result goes to `onResult` as soon as it is in. Resolves when the read has ended, its child gone; never rejects. Aborting `signal`
 * stops the running child, starts no further one, and reports nothing more.
 */
export type AccountsRead = (signal: AbortSignal, onResult: OnAccount, only?: AccountProvider) => Promise<void>;

/**
 * The most a stop waits for a read to end, in milliseconds: a reader that was closing after an answer has three waits left (close, SIGTERM, SIGKILL), and
 * one more wait on top. After an abort a reader sends SIGTERM at once, so it ends sooner.
 */
export const ACCOUNTS_STOP_WAIT_MS = 3 * Math.max(CLAUDE_GRACE_MS, GRACE_MS) + GRACE_MS;

/** Calls `onResult` and drops a throw: a throwing listener stops nothing. */
function tell(onResult: OnAccount, provider: AccountProvider, result: AccountResult): void {
  try { onResult(provider, result); } catch { /* The listener's problem, not the read's. */ }
}

/**
 * `readAccounts` under its bound, which the caller of the single reads enforces: past `timeoutMs` the read is aborted (its child stopped) and every CLI
 * of `providers` it had not reported yet is reported, `failed` when the gate allows it and `not-checked` when not, so a page never waits for good.
 * Aborting `signal` stops it with nothing more reported. Never rejects.
 */
export async function readAccountsWithin(
  providers: readonly Provider[], gate: AccountGate, deps: AccountDeps, signal: AbortSignal, onResult: OnAccount, timeoutMs: number = ACCOUNTS_READ_TIMEOUT_MS,
): Promise<void> {
  const inner = new AbortController();
  const stop = (): void => { inner.abort(); };
  let timedOut = false;
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  const timer = setTimeout(() => { timedOut = true; stop(); }, Math.max(0, timeoutMs));
  const reported = new Set<AccountProvider>();
  try {
    await readAccounts(providers, gate, deps, inner.signal, (provider, result) => { reported.add(provider); onResult(provider, result); });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  if (!timedOut || signal.aborted) return;
  for (const provider of ACCOUNT_PROVIDERS.filter((candidate) => providers.includes(candidate) && !reported.has(candidate))) {
    tell(onResult, provider, gate(provider) ? { state: "read", ...ACCOUNT_FAILED } : { state: "not-checked" });
  }
}
