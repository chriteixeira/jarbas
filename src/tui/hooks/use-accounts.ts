import { useEffect, useRef, useState } from "react";
import { ACCOUNT_FAILED } from "../../inventory/account/account-read.js";
import type { AccountResult } from "../../inventory/account/account-read.js";
import { ACCOUNTS_STOP_WAIT_MS } from "../../inventory/account/accounts-read.js";
import type { AccountsByProvider, AccountsRead } from "../../inventory/account/accounts-read.js";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { AccountProvider } from "../../providers/account.js";
import { useLatest } from "./use-latest.js";

/** When each CLI's last result came in (ISO), by CLI. Only a read result (`read` or `failed`) has a time. */
export type AccountsReadAt = Partial<Record<AccountProvider, string>>;

/** One CLI's result as it comes in, or the end of the read. */
type AccountUpdate = { provider: AccountProvider; result: AccountResult } | "done";

const NONE: ReadonlySet<AccountProvider> = new Set();

/** A result that counts as known: the account was read, or the read failed. `not-checked` (the setup refused it at read time) does not. */
export const hasAccountResult = (result: AccountResult | undefined): boolean => result?.state === "read";

/**
 * The accounts of the whole run, in memory only (email and organisation included): never written, logged, or printed, and shown only by an overview.
 * A read starts only when the app asks (`readAll`, `readOne`): there is no timer. At most one read runs, through one runner, so never two account
 * children at once: a request while a read runs is ignored (the read in flight serves when it covers that CLI; the app never asks otherwise). Each CLI's
 * result replaces its value as soon as it is in, with its time, so one CLI shows while the next is read; until then a CLI keeps its last value. A read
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
  const [reading, getReading, setReading] = useLatest<ReadonlySet<AccountProvider>>(NONE);
  // The CLI of the read in flight when it is one overview's own read (`readOne`), else undefined.
  const single = useRef<AccountProvider | undefined>(undefined);

  useEffect(() => () => { runner.abort(); }, [runner]);

  function settle(provider: AccountProvider, result: AccountResult): void {
    setAccounts({ ...getAccounts(), [provider]: result });
    if (hasAccountResult(result)) setReadAt({ ...getReadAt(), [provider]: now().toISOString() });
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

  return { accounts, getAccounts, readAt, reading, isReading, readAll, readOne, abort, abortOne, stop };
}
