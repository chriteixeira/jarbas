import type { Provider } from "../../catalog/catalog.js";
import type { SetupChoice } from "../../config/setup.js";
import type { AreaKey } from "../../inventory/rows.js";
import { hasAccountReader } from "../../providers/account.js";
import type { AccountProvider } from "../../providers/account.js";
import type { AreaId, Screen } from "../lib/areas.js";
import { hasAccountResult } from "./use-accounts.js";
import type { useAccounts } from "./use-accounts.js";
import type { useBusy } from "./use-busy.js";
import type { useInventoryProbe } from "./use-inventory-probe.js";
import { useLatest } from "./use-latest.js";
import type { useUpdateCheck } from "./use-update-check.js";

interface NavigationArgs {
  /** Where Jarbas starts: the Setup screen (`settings`) on the first start, Home otherwise, and the agent an overview shows until another is opened. */
  start: { screen: Screen; agent: Provider };
  /** The saved choice, which decides what an overview reads, and whether the Create and Restore pages may open (only after the first save). */
  saved: { get: () => SetupChoice | undefined };
  /** What an agent's overview may read under the saved choice (`overviewReads`, `overviewHasAccount`). Passed in: they live in `screens/`, which a hook may not import. */
  overview: {
    reads: (saved: SetupChoice | undefined, provider: Provider) => readonly AreaKey[];
    hasAccount: (saved: SetupChoice | undefined, provider: Provider) => provider is AccountProvider;
  };
  /** What a switch holds and starts: the shell's busy guard, the area reads, the account store, and the update check. */
  shell: {
    busy: Pick<ReturnType<typeof useBusy>, "isBusy">;
    probe: Pick<ReturnType<typeof useInventoryProbe>, "enter" | "enterAgent" | "leave">;
    accounts: Pick<ReturnType<typeof useAccounts>, "getAccounts" | "readOne" | "abortOne">;
    updates: Pick<ReturnType<typeof useUpdateCheck>, "start">;
  };
  /**
   * The failure notices a switch clears: the Setup screen's (on a switch to it) and a turn-on prompt's (on every switch). They belong to `useSetupSave`,
   * which takes this hook's `goTo`, so the app passes them as callbacks: they are only called after the render in which both hooks exist.
   */
  clear: { setupNotice: () => void; promptNotice: () => void };
  /** Asks again which sessions run (the app's `readRunning`, which also decides whether a read may start). */
  reads: { readRunning: () => void };
}

/** What is shown: the screen, and the agent whose overview the `agent` screen shows (kept on every screen, so the last one stays when the overview is left). */
interface Place {
  screen: Screen;
  agent: Provider;
}

/**
 * Which screen is shown and how it changes. The list and Home stay mounted while another screen is shown (hidden), so the list's search, selection, scope, and
 * archived toggle, and Home's selection, are as they were when the user comes back. The first start, with no saved setup, is on the Setup screen: Home and the list
 * are mounted and hidden, and nothing has run.
 *
 * The screen and the agent are one value, so a switch to an overview sets both at once. `getScreen` and `getAgent` are the getters for key handlers: a key that
 * arrives in the same tick as the one that switched screens still reaches the handler of the screen that is leaving, and `getScreen` is what tells it to do nothing.
 */
export function useNavigation({ start, saved, overview, shell, clear, reads }: NavigationArgs) {
  const { busy, probe, accounts, updates } = shell;
  const [place, getPlace, setPlace] = useLatest<Place>(start);
  const getScreen = (): Screen => getPlace().screen;
  const getAgent = (): Provider => getPlace().agent;

  /**
   * Shows `next`, with its agent set in the same step, so the reads an overview starts are for that agent. An area that reads starts its read when it opens and stops it
   * when it closes (`useInventoryProbe`). A switch to the screen already shown does nothing.
   */
  function show(next: Place): void {
    const from = getPlace();
    if (from.screen === next.screen) return;
    setPlace(next);
    if (next.screen === "settings") clear.setupNotice();
    clear.promptNotice();
    probe.leave(from.screen);
    // Leaving an overview stops only its own account read: a read of every CLI goes on, and what the store holds stays.
    if (from.screen === "agent" && hasAccountReader(from.agent)) accounts.abortOne(from.agent);
    // An agent's overview reads what the saved setup allows for that one CLI, as an area page reads when it opens, and its account when the store has none.
    if (next.screen === "agent") {
      probe.enterAgent(next.agent, overview.reads(saved.get(), next.agent));
      enterAccount(next.agent);
    } else probe.enter(next.screen);
    // Home is shown again: the update check asks once more (it waits for its interval itself). The Setup screen and the areas are not Home.
    if (next.screen === "home") updates.start();
  }

  /** Shows another screen, with the agent as it was. */
  function goTo(next: Screen): void {
    show({ screen: next, agent: getAgent() });
  }

  /**
   * The account of an overview that opens: a result in the store (read or failed) is shown as it is and nothing starts; a read of every CLI that will
   * still report this one serves (the page shows `reading` until its answer); otherwise this CLI alone is read, as before the store, when it is checked.
   */
  function enterAccount(provider: Provider): void {
    if (!overview.hasAccount(saved.get(), provider) || hasAccountResult(accounts.getAccounts()[provider])) return;
    accounts.readOne(provider); // Ignored while a read runs.
  }

  /** Home's Enter or digit. Off while the shell is busy, and (through its `blocked`) once Home is no longer the screen. Opening Sessions reads which sessions run, unless a read is in flight. */
  function openArea(id: AreaId): void {
    if (busy.isBusy()) return;
    if (id === "sessions" && getScreen() !== "sessions") reads.readRunning();
    goTo(id);
  }

  /**
   * Settings' Enter on a row of its Backup part: the Create or the Restore page. Off while the shell is busy, and before the first save (the first-start
   * Setup screen has no such row, and nothing may run before the save).
   */
  function openBackupPage(page: "create" | "restore"): void {
    if (busy.isBusy() || saved.get() === undefined) return;
    goTo(page);
  }

  /** Home's Enter on an agent row: that agent's overview. Off while the shell is busy, like an area. */
  function openAgent(provider: Provider): void {
    if (busy.isBusy()) return;
    show({ screen: "agent", agent: provider });
  }

  return {
    screen: place.screen, getScreen, agent: place.agent, getAgent, goTo, openArea, openAgent,
    openCreate: (): void => { openBackupPage("create"); }, openRestore: (): void => { openBackupPage("restore"); },
  };
}
