import { useState } from "react";
import type { Feature, SetupChoice, SetupDraft } from "../../config/setup.js";
import type { Screen } from "../lib/areas.js";
import { withFeatureOn } from "../lib/turn-on.js";
import type { useAccounts } from "./use-accounts.js";
import type { useBusy } from "./use-busy.js";
import type { useInventoryProbe } from "./use-inventory-probe.js";
import { useLatest } from "./use-latest.js";
import type { useSync } from "./use-sync.js";

interface SetupSaveArgs {
  /** Writes the config (`TuiProps.saveSetup`; the mode and the update check only with the Setup screen's save), and the fixed text a write that rejects shows. */
  write: { saveSetup: (choice: SetupChoice, syncOnStart?: boolean, checkUpdates?: boolean) => Promise<void>; failedText: string };
  /** The sync mode and the update check as stored when Jarbas started: what the Setup screen shows until a save here writes others. */
  stored: { syncOnStart: boolean; checkUpdates: boolean };
  /** The saved choice. The app owns it (every page reads it) and a save here replaces it. */
  saved: { get: () => SetupChoice | undefined; set: (choice: SetupChoice) => void };
  /** The screen shown, and the switch to another (`useNavigation`'s `goTo`, which also clears the notices below; never the agent overview). */
  screen: { get: () => Screen; goTo: (next: Exclude<Screen, "agent">) => void };
  /** What a save holds and stops: the shell's busy state, the version checks and the area reads, the account read, and the quit flag (set on quit, never cleared). */
  shell: {
    busy: Pick<ReturnType<typeof useBusy>, "begin" | "end" | "change">;
    probe: Pick<ReturnType<typeof useInventoryProbe>, "abortVersions" | "enter" | "leave">;
    accounts: Pick<ReturnType<typeof useAccounts>, "abort">;
    quitting: { readonly current: boolean };
  };
  /** What a save changes on screen besides the notices: Home's sync line (the app builds its state, a hook never imports a screen) and the new-options line. */
  show: { syncLine: { running: () => void }; optionsSeen: () => void };
  /** The sync that follows a save, and the registration quit waits on. */
  syncs: Pick<ReturnType<typeof useSync>, "track" | "untrack" | "reloadAndShow">;
}

/**
 * Both saves of the setup: the Setup screen's (`save`: writes the choice, the sync mode, and the update check, goes Home, then syncs) and a turn-on prompt's
 * (`turnOn`: writes the choice with the page's feature added and stays on the page). Each takes the shell in the same tick, so a second Enter does nothing,
 * and registers itself with `syncs.track`, so quit waits for the write. It owns what only a save changes: the failure notices of the two screens and the
 * sync mode and update check the Setup screen shows. `useNavigation`'s `goTo` clears the notices when the user leaves (`clearSetupNotice`, `clearPromptNotice`).
 */
export function useSetupSave({ write, stored, saved, screen, shell, show, syncs }: SetupSaveArgs) {
  const { saveSetup, failedText } = write;
  const { busy, probe, accounts, quitting } = shell;
  // The failure text of a save that did not work, shown on the Setup screen.
  const [setupNotice, setSetupNotice] = useState<string | undefined>(undefined);
  // The failure text of a save from a page's turn-on prompt, shown on that prompt.
  const [promptNotice, setPromptNotice] = useState<string | undefined>(undefined);
  // The sync mode as the Setup screen shows it (`auto` is checked): the stored one, then the one the last save wrote. A turn-on from a page never changes it.
  const [syncOnStart, , setSyncOnStart] = useLatest(stored.syncOnStart);
  // "Check for updates" as the Setup screen shows it: the stored one, then the one the last save wrote.
  const [checkUpdates, , setCheckUpdates] = useLatest(stored.checkUpdates);

  /**
   * Enter on the Setup screen: saves, goes to Home, and refreshes it under the new choices (the version checks, and a sync that obeys the sync mode),
   * then reads the accounts once when Show usage limits allows it.
   * Busy from the first moment (set in the same tick, so a second Enter does nothing, and Home takes no key until the refresh has
   * ended). A save that fails leaves the screen as it is with a fixed failure text. Quit waits for it like it waits for a reload.
   */
  function save(draft: SetupDraft): void {
    if (!busy.begin("saving")) return;
    setSetupNotice(undefined);
    syncs.track(saveAndShow(draft));
  }

  async function saveAndShow({ syncOnStart: mode, checkUpdates: updatesOn, ...choice }: SetupDraft): Promise<void> {
    try {
      await saveSetup(choice, mode, updatesOn);
    } catch {
      busy.end();
      syncs.untrack();
      setSetupNotice(failedText);
      return;
    }
    if (quitting.current) return;
    saved.set(choice);
    show.optionsSeen();
    setSyncOnStart(mode);
    setCheckUpdates(updatesOn);
    show.syncLine.running();
    probe.abortVersions("checking");
    accounts.abort();
    screen.goTo("home");
    busy.change("syncing");
    // Once the refresh has ended (its sync too, when one runs): the accounts are read under the choice just saved (`readLimits`: only with Show usage limits).
    await syncs.reloadAndShow({ versions: true, explicit: false, limits: true });
  }

  /**
   * Enter on a turn-on prompt: saves the choice with the page's feature added, stays on the page, and then shows it. Busy, quit, and failure
   * work as in `save`: busy in the same tick (a second Enter does nothing), quit waits for the write, and a failed save leaves the prompt up
   * with the fixed failure text.
   */
  function turnOn(feature: Feature): void {
    const current = saved.get();
    // The prompt's `blocked` already covers a busy shell in the app; this is defence in depth, as in `openTarget`, pinned by the hook's own test only.
    if (current === undefined || !busy.begin("saving")) return;
    setPromptNotice(undefined);
    syncs.track(turnOnAndShow(feature, withFeatureOn(current, feature)));
  }

  async function turnOnAndShow(feature: Feature, choice: SetupChoice): Promise<void> {
    try {
      await saveSetup(choice);
    } catch {
      busy.end();
      syncs.untrack();
      setPromptNotice(failedText);
      return;
    }
    if (quitting.current) return;
    saved.set(choice);
    if (feature === "sync") {
      // As `r` in the list: an explicit sync, and the version checks are not run again. The list appears with the sync.
      show.syncLine.running();
      probe.abortVersions("unknown");
      accounts.abort();
      busy.change("syncing");
      await syncs.reloadAndShow({ versions: false, explicit: true, limits: false });
      return;
    }
    busy.end();
    syncs.untrack();
    // Only that area's read starts again (it reads the saved setup itself), and only while the page is still the screen.
    if (screen.get() === feature) {
      probe.leave(feature);
      probe.enter(feature);
    }
  }

  return {
    setupNotice,
    promptNotice,
    syncOnStart,
    checkUpdates,
    save,
    turnOn,
    clearSetupNotice: (): void => { setSetupNotice(undefined); },
    clearPromptNotice: (): void => { setPromptNotice(undefined); },
  };
}
