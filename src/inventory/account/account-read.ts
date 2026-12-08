import type { Provider } from "../../catalog/catalog.js";
import { DETECT_TIMEOUT_MS, findCli } from "../../providers/cli-detect.js";
import { readCodexAccount } from "../../providers/codex/account.js";
import type { CodexAccount } from "../../providers/codex/account.js";
import { GRACE_MS, WORST_CASE_MS } from "../../providers/codex/app-server.js";
import type { SpawnFn } from "../../providers/codex/app-server.js";
import type { SessionLister } from "../../providers/types.js";
import type { AreaResult } from "../probe.js";

/** The providers whose account Jarbas can ask for: Codex only. */
export const ACCOUNT_PROVIDERS: readonly Provider[] = ["codex"];

/**
 * What the account read came to: the whitelisted account, or `failed` (the program is missing, did not answer in time, broke the protocol, has no
 * login, or anything else). A failure carries no reason and no text: the page shows one fixed line for all of them.
 */
export type AccountRead = { outcome: "read"; account: CodexAccount } | { outcome: "failed" };

/** What the probe reports for the account. `not-checked` is Codex not being checked in the saved setup: nothing was started. */
export type AccountResult = AreaResult<AccountRead>;

export const ACCOUNT_FAILED: AccountRead = { outcome: "failed" };

/**
 * The most the account read may take, in milliseconds: finding the program, then the app-server client's own worst case (its deadline and the three
 * waits of its stop sequence), and one more wait. The client's deadline ends a slow server first; this bound is the net behind it. A test pins it.
 */
export const ACCOUNT_READ_TIMEOUT_MS = DETECT_TIMEOUT_MS + WORST_CASE_MS + GRACE_MS;

/** What the account read needs. */
export interface AccountDeps {
  /** The Codex lister, for its `detect()`: the program started is the absolute path it finds. None means not found. */
  lister: SessionLister | undefined;
  /** The most detection may take, in milliseconds. */
  detectTimeoutMs?: number;
  /** Starts `codex app-server` (default: the one spawn module). Tests inject a fake. */
  spawnProcess?: SpawnFn;
}

/**
 * Asks Codex for its account, plan, and usage limits: finds the program (nothing is started for that), then runs `readCodexAccount`. Never rejects:
 * every failure is `ACCOUNT_FAILED`, and its reason is dropped (it could be anything the provider said). Nothing is stored, logged, or printed: the
 * result goes only to the overview, which keeps it while it is open. `signal` stops it, the child included.
 */
export async function readAccount(deps: AccountDeps, signal: AbortSignal): Promise<AccountRead> {
  try {
    const program = await findCli(deps.lister, deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
    if (signal.aborted || program === undefined) return ACCOUNT_FAILED; // Left before the start: nothing is started.
    return { outcome: "read", account: await readCodexAccount({ command: program, spawnProcess: deps.spawnProcess, signal }) };
  } catch {
    return ACCOUNT_FAILED;
  }
}
