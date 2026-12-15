import { useEffect, useEffectEvent, useRef } from "react";
import type { CatalogEntry } from "../../catalog/catalog.js";
import type { TuiData } from "../app-types.js";
import type { Screen } from "../lib/areas.js";
import { SYNC_RESULT_TEXTS as SYNC_TEXTS } from "../lib/status-texts.js";
import type { useAccounts } from "./use-accounts.js";
import type { useBusy } from "./use-busy.js";
import type { useInventoryProbe } from "./use-inventory-probe.js";
import type { useRunning } from "./use-running.js";

/** The texts a sync leaves on the status line live in `lib/status-texts.ts`; they stay exported here for this hook's tests. */
export { SYNC_TEXTS };

/** Notices on one status line. */
export const joinNotices = (notices: string[]): string => notices.join("  ");

interface SyncArgs {
  /** Syncs and reads the catalog again (`TuiProps.reload`). */
  reload: (explicit: boolean) => Promise<TuiData>;
  /** The sync right after the first draw: whether it runs (taken once), and what goes first on the status line when it ends. */
  startUp: { run: boolean; lead: readonly string[] };
  /**
   * Where a sync's result goes: the list, the status line, the sync line on Home (a hook never imports a screen, so the app builds its states: running, ended with
   * what the reload returned, failed with a text), and the screen that decides whether the list says "Sync finished.".
   */
  show: {
    setEntries: (entries: CatalogEntry[]) => void;
    setStatus: (text: string) => void;
    syncLine: { running: () => void; ended: (data: TuiData) => void; failed: (text: string) => void };
    getScreen: () => Screen;
  };
  /** What a sync holds and stops: the shell's busy state, the version checks, the account read, the running read, and the quit flag (set on quit, never cleared). */
  shell: {
    busy: Pick<ReturnType<typeof useBusy>, "begin" | "end">;
    probe: Pick<ReturnType<typeof useInventoryProbe>, "abortVersions" | "restartVersions">;
    accounts: Pick<ReturnType<typeof useAccounts>, "abort">;
    running: Pick<ReturnType<typeof useRunning>, "isReading">;
    quitting: { readonly current: boolean };
  };
  /** The reads that follow a sync (the app's own, as the handoff and Sessions use them too): every CLI's account (Show usage limits), and the running sessions. */
  reads: { readLimits: () => void; readRunning: () => void };
}

/**
 * Every sync of the catalog and what follows it: the start-up sync, `r` (`resync`), and the reload that a save starts (`reloadAndShow`, which `useSetupSave`
 * calls). `pending` is the reload that is running, if any: a reload writes the catalog, so quit waits for it (a short while) instead of ending the
 * process in the middle of the write, which would leave the lock file behind. The save and the turn-on `track` and `untrack` theirs too, as they hold the shell the same way.
 */
export function useSync({ reload, startUp, show, shell, reads }: SyncArgs) {
  const { setEntries, setStatus, syncLine, getScreen } = show;
  const { busy, probe, accounts, running, quitting } = shell;
  const reloading = useRef<Promise<void> | undefined>(undefined);

  /**
   * Syncs and shows the result. `versions` starts the version checks again once the sync has ended, and `limits` the read of every CLI's account
   * (`readLimits`); `explicit` is a sync the user asked for (`r`); `lead` goes first on the status line.
   */
  async function reloadAndShow({ versions: rerunVersions, explicit, limits, lead = [] }: { versions: boolean; explicit: boolean; limits: boolean; lead?: readonly string[] }): Promise<void> {
    try {
      const data = await reload(explicit);
      setEntries(data.entries);
      // Only a sync asked for with `r` in the list says it finished there. A sync at start, after a save, or from Home's `r` leaves no such line: Home's
      // own sync line says it, and the list would show it later as if it had just synced. `lead` goes first (the start's fallback to all sessions).
      const result = data.notices.length > 0 ? data.notices : explicit && getScreen() === "sessions" ? [SYNC_TEXTS.synced] : [];
      setStatus(joinNotices([...lead, ...result]));
      syncLine.ended(data);
    } catch {
      setStatus(SYNC_TEXTS.reloadFailed);
      syncLine.failed(SYNC_TEXTS.reloadFailed);
    } finally {
      busy.end();
      reloading.current = undefined;
    }
    // Only now, after the sync has ended (whatever it came to) and never when Jarbas is quitting: no version check or account read runs next to the
    // sync (it starts `codex app-server` too).
    if (quitting.current) return;
    if (rerunVersions) probe.restartVersions();
    if (limits) reads.readLimits();
  }

  /**
   * `r`: syncs again. It does nothing while a refresh runs, the sync (`busy`) or a running read (`isReading`), so a refresh never starts twice.
   * The version checks are aborted first, so none runs next to the sync (it starts provider programs of its own). On Home they then start again from `checking` once the sync has ended, so what is installed is as fresh as the sessions. After a sync started in
   * the list the cells that were still being checked stay `unknown` until Home's `r`: the list's `r` only syncs.
   */
  function resync(rerunVersions: boolean): void {
    if (running.isReading() || !busy.begin("syncing")) return;
    syncLine.running();
    probe.abortVersions(rerunVersions ? "checking" : "unknown");
    accounts.abort(); // The sync starts `codex app-server` too: the accounts are read again once it has ended.
    reads.readRunning(); // Beside the sync, not after it: the marks do not wait for the listing.
    reloading.current = reloadAndShow({ versions: rerunVersions, explicit: true, limits: true });
  }

  /**
   * The start-up sync, right after the first draw: as the refresh after a save (it obeys Sync on start, then the version checks start). The busy state
   * was set from the first render (`startUp.run`), so this only starts it. Quit waits for it like it waits for a reload.
   */
  const startUpNow = useEffectEvent(() => {
    if (quitting.current) return;
    reloading.current = reloadAndShow({ versions: true, explicit: false, limits: true, lead: startUp.lead });
  });
  const { run } = startUp;
  useEffect(() => {
    if (run) startUpNow();
  }, [run]);

  /** With no start-up sync, the accounts are read right after the first draw (`readLimits`: only with a saved setup). Unmounting aborts it (`useAccounts`). */
  const startLimits = useEffectEvent(() => { if (!run) reads.readLimits(); });
  useEffect(() => { startLimits(); }, []);

  return {
    resync,
    reloadAndShow,
    /** The reload that is running, for quit to wait for. */
    pending: (): Promise<void> | undefined => reloading.current,
    /** Registers a running save or turn-on for quit to wait for. `reloadAndShow` clears it when its sync ends; a save that fails clears it itself. */
    track: (started: Promise<void>): void => { reloading.current = started; },
    untrack: (): void => { reloading.current = undefined; },
  };
}
