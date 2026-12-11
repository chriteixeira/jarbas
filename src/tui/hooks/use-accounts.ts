import { useEffect, useRef, useState } from "react";
import { ACCOUNT_FAILED } from "../../inventory/account/account-read.js";
import type { AccountResult } from "../../inventory/account/account-read.js";
import { ACCOUNTS_STOP_WAIT_MS } from "../../inventory/account/accounts-read.js";
import type { AccountsByProvider, AccountsRead } from "../../inventory/account/accounts-read.js";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { AccountProvider } from "../../providers/account.js";
import { useLatest } from "./use-latest.js";

/** A time per CLI (ISO): when its last result came in (`readAt`; only a read result, `read` or `failed`, has one), or when a refresh failed over a kept account (`failedAt`). */
export type AccountsReadAt = Partial<Record<AccountProvider, string>>;

/** One CLI's result as it comes in, or the end of the read. */
type AccountUpdate = { provider: AccountProvider; result: AccountResult } | "done";

const NONE: ReadonlySet<AccountProvider> = new Set();

/** A result that counts as known: the account was read, or the read failed. `not-checked` (the setup refused it at read time) does not. */
export const hasAccountResult = (result: AccountResult | undefined): boolean => result?.state === "read";

/** A read that failed, whatever the reason. */
const isFailure = (result: AccountResult | undefined): boolean => result?.state === "read" && result.outcome === "failed";
/** A value worth keeping over a later failure: the account was read. */
const isGood = (result: AccountResult | undefined): boolean => result?.state === "read" && result.outcome === "read";

/**
 * The accounts of the whole run, in memory only (email and organisation included): never written, logged, or printed, and shown only by an overview.
 * A read starts only when the app asks (`readAll`, `readOne`): there is no timer. At most one read runs, through one runner, so never two account
 * children at once: a request while a read runs is ignored (the read in flight serves when it covers that CLI; the app never asks otherwise). Each CLI's
 * result replaces its value as soon as it is in, with its time, so one CLI shows while the next is read; until then a CLI keeps its last value. A
 * failure over an account that was read keeps that account and its time, and `failedAt` holds when the refresh failed (only the time: never a reason),
 * until the next result of that CLI that is not a failure clears it. A failure with no account read before is stored as `failed`. A read
 * that fails (it should not: it never rejects) makes every CLI it still had to report `failed`. `reading` is the set of CLIs the read in flight still
 * has to report; `isReading` is the same for key handlers. Unmounting aborts the read; `abort` is for a sync, an open, and quit, `abortOne` for
 * leaving an overview whose own read runs, `stop` (abort and wait, bounded, until the child is gone) for handing the terminal over and quit. Each
 * ends `reading`, and the answer of an aborted read is dropped.
 */
export function useAccounts(read: AccountsRead | undefined, now: () => Date = () => new Date()) {
  // Taken once: the app's read is built once at start.
  const [source] = useState(() => read);
  const [runner] = useState(() => createProbeRunner(ACCOUNTS_STOP_WAIT_MS));
  const [accounts, getAccounts, setAccounts] = useLatest<AccountsByProvider>({});
  const [readAt, getReadAt, setReadAt] = useLatest<AccountsReadAt>({});
  const [failedAt, getFailedAt, setFailedAt] = useLatest<AccountsReadAt>({});
  const [reading, getReading, setReading] = useLatest<ReadonlySet<AccountProvider>>(NONE);
  // The CLI of the read in flight when it is one overview's own read (`readOne`), else undefined.
  const single = useRef<AccountProvider | undefined>(undefined);

  useEffect(() => () => { runner.abort(); }, [runner]);

  /** Records `result`: a failure over a value that was read keeps that value and its time, and notes when the refresh failed; anything else replaces it. */
  function keep(provider: AccountProvider, result: AccountResult): void {
    const others = { ...getFailedAt() };
    delete others[provider];
    if (isFailure(result) && isGood(getAccounts()[provider])) {
      setFailedAt({ ...others, [provider]: now().toISOString() });
      return;
    }
    setFailedAt(others);
    setAccounts({ ...getAccounts(), [provider]: result });
    if (hasAccountResult(result)) setReadAt({ ...getReadAt(), [provider]: now().toISOString() });
  }

  function settle(provider: AccountProvider, result: AccountResult): void {
    keep(provider, result);
    const left = new Set(getReading());
    left.delete(provider);
    setReading(left);
  }

  function finish(): void {
    single.current = undefined;
    setReading(NONE);
  }

  /** The read itself failed (it never rejects): every CLI it still had to report is `failed`. */
  function failPending(): void {
    for (const provider of getReading()) settle(provider, { state: "read", ...ACCOUNT_FAILED });
    finish();
  }

  /** Starts a read that will report `providers`, unless one is in flight or there is nothing to read. */
  function begin(providers: readonly AccountProvider[], only: AccountProvider | undefined): void {
    if (source === undefined || providers.length === 0 || getReading().size > 0) return;
    single.current = only;
    setReading(new Set(providers));
    runner.start<AccountUpdate>(
      (emit, signal) => source(signal, (provider, result) => { emit({ provider, result }); }, only).then(() => { emit("done"); }),
      (update) => { if (update === "done") finish(); else settle(update.provider, update.result); },
      failPending,
    );
  }

  /** Reads every CLI of `providers` (those Show usage limits allows), one after the other. Ignored while a read runs. */
  function readAll(providers: readonly AccountProvider[]): void {
    begin(providers, undefined);
  }

  /** Reads `provider` alone, for its overview. Ignored while a read runs. */
  function readOne(provider: AccountProvider): void {
    begin([provider], provider);
  }

  const isReading = (): boolean => getReading().size > 0;

  function abort(): void {
    runner.abort();
    finish();
  }

  /** Aborts the read in flight only when it is `provider`'s own overview read: a read of every CLI goes on. */
  function abortOne(provider: AccountProvider): void {
    if (single.current === provider && isReading()) abort();
  }

  function stop(): Promise<void> {
    finish();
    return runner.stop();
  }

  return { accounts, getAccounts, readAt, failedAt, reading, isReading, readAll, readOne, abort, abortOne, stop };
}
