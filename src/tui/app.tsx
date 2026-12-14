import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useApp, useInput, useWindowSize } from "ink";
import type { CatalogEntry, Provider } from "../catalog/catalog.js";
import { allows, choiceSetup, defaultChoice } from "../config/setup.js";
import type { Feature, SetupChoice, SetupDraft, SetupOption } from "../config/setup.js";
import type { Handoff, LaunchRequest, OpenSession, PrepareOpen } from "../launch/open.js";
import type { Terminal } from "../launch/terminal.js";
import type { JumpOutcome, RunningJump } from "../launch/jump.js";
import { within } from "../process/within.js";
import type { McpResult } from "../inventory/mcp/mcp-read.js";
import { mcpView } from "../inventory/mcp/mcp-view.js";
import type { SkillsResult } from "../inventory/skills/skills-read.js";
import { skillsView } from "../inventory/skills/skills-view.js";
import type { AccountsRead } from "../inventory/account/accounts-read.js";
import { ACCOUNT_PROVIDERS, hasAccountReader } from "../providers/account.js";
import { inventoryRows } from "../inventory/rows.js";
import type { AreaRead, VersionProbe } from "../inventory/probe.js";
import type { RunningRead } from "../providers/running.js";
import type { AreaId, Screen } from "./lib/areas.js";
import { FEATURE_OF_AREA, promptKind, withFeatureOn } from "./lib/turn-on.js";
import type { PromptKind } from "./lib/turn-on.js";
import { TurnOnPrompt } from "./components/turn-on-prompt.js";
import { HomeScreen } from "./screens/home/home-screen.js";
import { homeLimit } from "./lib/limits.js";
import { McpScreen } from "./screens/areas/mcp/mcp-screen.js";
import { newTabOrder, newTabTarget, openTargets, withJump } from "./screens/sessions/open-targets.js";
import type { MenuItem, OpenTargetId } from "./screens/sessions/open-targets.js";
import type { TuiResult } from "./screens/sessions/result.js";
import { startingView } from "./screens/sessions/scope.js";
import type { ScopeStart } from "./screens/sessions/scope.js";
import { SessionList } from "./screens/sessions/session-list.js";
import { SkillsScreen } from "./screens/areas/skills/skills-screen.js";
import { AgentScreen } from "./screens/agent/agent-screen.js";
import { agentOverview, overviewHasAccount, overviewReads } from "./screens/agent/agent-overview.js";
import { SETUP_TEXTS } from "./screens/setup/setup-items.js";
import { SetupScreen } from "./screens/setup/setup-screen.js";
import { syncState } from "./screens/home/sync-line.js";
import type { SyncOutcome, SyncState } from "./screens/home/sync-line.js";
import type { UpdateCheck, UpdateNotice } from "../update/check.js";
import { useInventoryProbe } from "./hooks/use-inventory-probe.js";
import { hasAccountResult, useAccounts } from "./hooks/use-accounts.js";
import { useLatest } from "./hooks/use-latest.js";
import { useRunning } from "./hooks/use-running.js";
import { useNewOptions } from "./hooks/use-new-options.js";
import type { AnnounceOptions } from "./hooks/use-new-options.js";
import { runningByEntry, runningPid } from "./lib/running.js";
import { ConfirmDialog } from "./components/confirm-dialog.js";
import { ALREADY_RUNNING_INITIAL, ALREADY_RUNNING_OPTIONS, ALREADY_RUNNING_TEXT } from "./screens/sessions/running-texts.js";

/** What the screen shows: the catalog entries and the notices from the sync that loaded them. */
export interface TuiData {
  entries: CatalogEntry[];
  /** Notices from the sync that loaded the entries, shown on the status line. A sync that could not run at all (the config or the catalog) is one of the fixed `SYNC_ERROR_TEXTS`, never the error's message, which can carry a file path. */
  notices: string[];
  /** What that sync came to, for the sync line on Home. Absent reads as `nothing` ran. The CLI always sets it. */
  sync?: SyncOutcome;
}

export interface TuiProps extends TuiData {
  /**
   * Syncs again and reads the catalog. Never writes to the terminal: its notices come back as data. `explicit` is a sync the user asked for (`r`): it
   * runs in manual sync mode too. The refresh after a save of the setup is not explicit: it obeys the sync mode.
   */
  reload: (explicit: boolean) => Promise<TuiData>;
  /**
   * The saved setup (the checked CLIs and features, as they count: `effectiveConfig`), or undefined when none was saved: the app then starts on the Setup screen, and nothing runs
   * (no version check, no sync, no config read) until the user saves it.
   */
  setup: SetupChoice | undefined;
  /**
   * Runs the start-up sync right after the first draw: `reload(false)`, which obeys Sync on start, as the refresh after a save does. Until it has
   * ended Home is busy as during `r` (the sync line says it runs), and the version checks start only after it. The CLI sets it when a setup was
   * saved before; absent reads as false: the entries and notices are then all the start shows, and the version checks start with the first paint.
   */
  syncOnMount?: boolean;
  /** The stored "Sync on start" (the sync mode `auto`), which the Setup screen shows. True when nothing is stored: the default mode is `auto`. It is not part of `setup`. */
  syncOnStart: boolean;
  /** "Check for updates" as the Setup screen shows it: the effective answer (`checkUpdatesShown`, which holds the one default). It is not part of `setup`. */
  checkUpdates: boolean;
  /**
   * Asks for a newer Jarbas, once, right after the first draw when a setup was saved before (never on the first start, before the save). It reads the
   * config itself and does nothing unless "Check for updates" counts as checked. Aborted on quit and before the terminal is handed over. Absent: no check.
   */
  updates?: UpdateCheck;
  /**
   * The options an update added that count as checked for the saved setup only by their default and that Home has not named before (`newOptions`).
   * Home names them on one line for this run, until a Settings save. Absent or empty: no line (always so on the first start).
   */
  newOptions?: readonly SetupOption[];
  /** Records that Home named `newOptions`, right after the first draw, so a later start does not name them again. Rejects when it cannot write; the app then shows nothing more. */
  announce?: AnnounceOptions;
  /** The CLIs found on PATH when Jarbas started (nothing was started to find out). The Setup screen shows `(not found)` for the others and pre-checks the found stable ones. */
  installed: ReadonlySet<Provider>;
  /**
   * Saves the setup, which the user confirmed, to the config. Rejects when it cannot be written. With `syncOnStart` and `checkUpdates` (the Setup
   * screen's save) the sync mode and the update check are written in the same update (`auto` when true); without them both are left as they are,
   * which is what a turn-on from a page does.
   */
  saveSetup: (choice: SetupChoice, syncOnStart?: boolean, checkUpdates?: boolean) => Promise<void>;
  /** Opens one session in its native CLI and returns one status line. */
  open: OpenSession;
  /** Runs the checks of an open without starting anything: for "Here, quit Jarbas after", which opens after the screen is gone. */
  prepare: PrepareOpen;
  /**
   * The terminals a session can also be opened in (tmux, iTerm2), in menu order, each with its availability (decided once at start) and its actions,
   * which open a checked request without handing over the terminal and return one status line. The "Open in" menu and Shift+Enter come from them.
   */
  terminals: readonly Terminal[];
  /** Starts the version checks (program found, version) and reports each result as it arrives. Called when the app starts and on `r` at Home. Never rejects. */
  versions: VersionProbe;
  /** Reads the MCP servers and returns the result. Called every time the MCP servers area or an agent's overview opens (then for that one CLI), never on Home. Never rejects. */
  mcp: AreaRead<McpResult>;
  /** Lists the skill folders and returns the result. Called every time the Skills area or an agent's overview opens (then for that one CLI), never on Home. Never rejects. */
  skills: AreaRead<SkillsResult>;
  /**
   * Asks Claude Code and Codex for the account, plan, and usage limits, one after the other, into one store that keeps them in memory until Jarbas quits
   * (`useAccounts`). Without `only` (every CLI Show usage limits allows; never before the first save, never on a timer): after the start-up sync (or the
   * first draw when there is none), after the sync of `r` on Home or in Sessions, after the refresh that follows a Setup save, and when the terminal
   * comes back from a session opened here. With
   * `only`: an overview that opens with nothing read for its CLI (Claude Code or Codex, checked in Settings), and `r` there. One read at a time; aborted
   * when a sync or an open starts and when the overview whose own read runs is left; stopped before a handoff, before "Here, quit Jarbas after", and on
   * quit. Never rejects.
   */
  accounts: AccountsRead;
  /**
   * Asks which sessions run right now (Claude Code only), for the marks of the Sessions list and the count on Home. It reads the config itself and
   * starts nothing unless Show running sessions counts as checked. Called after the first draw when a setup was saved, each time Sessions opens
   * from Home, and on `r`, beside the sync, but never while a read is in flight: that one serves. Never busy, no timer; while it runs `r` does
   * nothing and the status line says so. Aborted on quit, on Escape during a decision, and before the terminal is handed over. The answer stays in memory. Absent: no read, no mark.
   */
  running?: RunningRead;
  /**
   * Switches to the place where a running session's process runs (a tmux pane of this server, or an iTerm2 tab), for Enter on a session marked as running. It
   * reads the config itself and starts nothing unless Show running sessions counts as checked and tmux or iTerm2 can be reached. Absent: no place can be
   * reached, so Enter on a running session asks first.
   */
  jump?: RunningJump;
  /** Rows to draw. Defaults to the terminal height; tests pass a small number. */
  height?: number;
  /** Columns to draw. Defaults to the terminal width; tests pass a number. */
  width?: number;
  /** Time zone of the date column. Defaults to the system zone. */
  timeZone?: string;
  /** The scope folder and how it was asked for. The screen starts on it, or on the whole machine (see `startingView`). */
  scope: ScopeStart;
  /** Home directory, shown as `~` in the Details box and the Sessions title. The CLI passes its injected home. */
  home: string;
  /** How long quitting waits for a reload that is still writing, in milliseconds. Defaults to `QUIT_WAIT_MS`; tests pass a small number. */
  quitWaitMs?: number;
}

/**
 * The longest quit waits for a reload that is writing, so quit cannot hang. It is longer than the 5 second
 * provider listing budget (`LISTER_TIMEOUT_MS`), so a reload that is still listing finishes or times out first.
 */
export const QUIT_WAIT_MS = 6000;

export const STATUS = {
  syncing: "Syncing...",
  opening: "Opening...",
  saving: "Saving...",
  synced: "Sync finished.",
  reading: "Reading running sessions...",
  // The whole decision on a running session (Enter, or the menu's jump row): the fresh read, then the search in tmux or iTerm2, then the switch.
  looking: "Looking for the running session...",
  cancelled: "Cancelled.",
  reloadFailed: "Sync again failed: the catalog could not be read.",
  noNewTab: "No new-tab target is available here.",
  noneHere: "No sessions in this folder, so all sessions are shown.",
  switched: "Switched to the running session.",
  switchFailed: "Cannot switch to the running session.",
  notRunning: "This session is no longer running.",
  // The same words as the question's first line: the menu's jump says them as a status, as it asks nothing.
  cannotSwitch: ALREADY_RUNNING_TEXT.lines[0],
} as const;

const joinNotices = (notices: string[]): string => notices.join("  ");

/** No running mark: before the first answer, and while the saved choice does not allow the read. */
const NO_MARKS: ReadonlyMap<string, never> = new Map<string, never>();

/** The open "Open in" menu: the session it is for and its rows (the jump row first when the session had a running mark as the menu opened). */
interface MenuState {
  entry: CatalogEntry;
  targets: MenuItem[];
}

/** An open that waits for the answer to "This session is already running. Open another copy?": the target it was asked for and the session. */
interface PendingOpen {
  id: OpenTargetId;
  entry: CatalogEntry;
}

/**
 * The shell: it decides which screen is shown (Home, or an area: the session list, the MCP servers, or the skills) and whether the "Open
 * in" menu is open (the list's keys are then off and the menu's are on), owns the global keys
 * (Ctrl+C quits from anywhere), the status line text, and the slow work (sync, open) that the
 * screen asks for. While that work runs the screen ignores its keys. It exits with a `TuiResult`
 * when the user opens a session in a way that leaves Jarbas.
 */
export function App({ entries: initialEntries, notices, sync, reload, setup, syncOnMount = false, syncOnStart: storedSyncOnStart, checkUpdates: storedCheckUpdates, updates, newOptions, announce, running, jump, installed, saveSetup, open, prepare, terminals, versions, mcp, skills, accounts, scope, height, width, timeZone, home, quitWaitMs }: TuiProps) {
  const { exit, suspendTerminal } = useApp();
  const { rows, columns } = useWindowSize();
  const [entries, setEntries] = useState(initialEntries);
  // Decided once, from the entries the screen starts with: a later reload never moves the view.
  const [view] = useState(() => startingView(initialEntries, scope));
  const [status, setStatus] = useState(() => joinNotices(view.fellBack ? [STATUS.noneHere, ...notices] : notices));
  // Taken once: the start-up sync runs once, and it is busy from the first draw, so a key that arrives before the effect has run is ignored too.
  const [startSync] = useState(syncOnMount);
  const [busy, setBusy] = useState<string | undefined>(startSync ? STATUS.syncing : undefined);
  // Keys that arrive in the same tick as `o` still reach the list's handlers, which would act on a list that the menu has taken over: they read `getMenu`.
  const [menu, getMenu, showMenu] = useLatest<MenuState | undefined>(undefined);
  // The screen shown. Jarbas starts on Home. The list and Home stay mounted while another screen is shown (hidden), so the list's search,
  // selection, scope, and archived toggle, and Home's selection, are as they were when the user comes back.
  // The first start, with no saved setup, is on the Setup screen: Home and the list are mounted and hidden, and nothing has run.
  // A key that arrives in the same tick as the one that switched screens still reaches the handler of the screen that is leaving, and `getScreen` is what tells it to do nothing.
  const [screen, getScreen, setScreen] = useLatest<Screen>(setup === undefined ? "settings" : "home");
  // The agent whose overview the `agent` screen shows. Set before the switch, so the reads it starts are for this agent.
  const [agent, getAgent, setAgent] = useLatest<Provider>("claude-code");
  // The saved choice. Undefined until the first save: the Setup screen then says so, and starts from the defaults. A page whose feature is off (or with no CLI checked) shows a prompt in
  // place of its content (`promptKind`); the prompt's key handler reads the getter, so a key written in the same tick as a save sees the choice that save made.
  const [saved, getSaved, setSaved] = useLatest(setup);
  // The sync mode as the Setup screen shows it (`auto` is checked): the stored one, then the one the last save wrote. A turn-on from a page never changes it.
  const [syncOnStart, , setSyncOnStart] = useLatest(storedSyncOnStart);
  // "Check for updates" as the Setup screen shows it: the stored one, then the one the last save wrote.
  const [checkUpdates, , setCheckUpdates] = useLatest(storedCheckUpdates);
  // The newer Jarbas that Home shows, once the update check has found one.
  const [update, setUpdate] = useState<UpdateNotice | undefined>(undefined);
  // The options an update turned on, named on Home until a Settings save, and recorded once after the first draw.
  const optionsNotice = useNewOptions(newOptions ?? [], announce);
  // The update check that runs, if any: aborted on quit, before a handoff, and on unmount.
  const updateCheck = useRef<AbortController | undefined>(undefined);
  // The failure text of a save that did not work, shown on the Setup screen.
  const [setupNotice, setSetupNotice] = useState<string | undefined>(undefined);
  // The failure text of a save from a page's turn-on prompt, shown on that prompt.
  const [promptNotice, setPromptNotice] = useState<string | undefined>(undefined);
  // What the sync line on Home says.
  const [syncing, setSyncing] = useState<SyncState>(() => (startSync ? { kind: "running" } : syncState(sync, notices)));
  // The version checks (from the first paint, or after the start-up sync, again on `r` at Home) and the MCP servers and Skills reads (when their area, or an agent's overview, opens). See `useInventoryProbe`.
  // No version check runs next to the start-up sync: they start when it has ended (`reloadAndShow`).
  const probe = useInventoryProbe(versions, { mcp, skills }, setup !== undefined && !startSync);
  // The accounts of Claude Code and Codex (email and organisation included), in memory until Jarbas quits (`readLimits`, `enterAccount`, `refreshAccount`).
  const accountStore = useAccounts(accounts);
  // The sessions that run right now, as the last read reported them (`readRunning`).
  const runningReads = useRunning(running);
  // The question asked before a second copy of a running session opens, while it is shown. The list is hidden under it. Key handlers read the getter.
  const [confirm, getConfirm, setConfirm] = useLatest<PendingOpen | undefined>(undefined);
  // The decision that runs for Enter on a running session, or for the menu's jump row (the fresh read, then the jump), if any: aborted on quit and on Escape (`cancelDecision`).
  const deciding = useRef<AbortController | undefined>(undefined);
  // Set on quit. An open that was still checking when the user quit must not start the CLI afterwards.
  const quitting = useRef(false);
  // Set and checked synchronously by open and sync. `active` only changes after a render, so two
  // keys that arrive in the same tick would otherwise both pass the screen's `isActive` check.
  const working = useRef(startSync);
  // The reload that is running, if any. A reload writes the catalog, so quit waits for it (a short while)
  // instead of ending the process in the middle of the write, which would leave the lock file behind.
  const reloading = useRef<Promise<void> | undefined>(undefined);

  /**
   * Quits. The first quit waits until an account read has ended, its child gone (bounded by `ACCOUNTS_STOP_WAIT_MS`), and, while a reload is
   * writing, for that reload for at most `QUIT_WAIT_MS`; then it exits. A second quit does not wait.
   */
  function quit(): void {
    updateCheck.current?.abort();
    runningReads.abort();
    deciding.current?.abort();
    // Aborted now; resolves once an account child, also one aborted before (a sync, a left overview), is gone (bounded by the stop wait).
    const accountsStopped = accountStore.stop();
    const pending = reloading.current;
    if (quitting.current) {
      exit();
      return;
    }
    quitting.current = true;
    void Promise.all([accountsStopped, pending && within(() => pending, quitWaitMs ?? QUIT_WAIT_MS)]).then(() => { exit(); });
  }

  /** True while the "Open in" menu or the running question is open or another screen is shown, so the list's own callbacks do nothing. */
  const blocked = (): boolean => getMenu() !== undefined || getConfirm() !== undefined || getScreen() !== "sessions";

  /** Shows another screen. An area that reads starts its read when it opens and stops it when it closes (`useInventoryProbe`). A switch to the screen already shown does nothing. */
  function goTo(next: Screen): void {
    const from = getScreen();
    if (from === next) return;
    setScreen(next);
    if (next === "settings") setSetupNotice(undefined);
    setPromptNotice(undefined);
    probe.leave(from);
    // Leaving an overview stops only its own account read: a read of every CLI goes on, and what the store holds stays.
    const left = getAgent();
    if (from === "agent" && hasAccountReader(left)) accountStore.abortOne(left);
    // An agent's overview reads what the saved setup allows for that one CLI, as an area page reads when it opens, and its account when the store has none.
    if (next === "agent") {
      probe.enterAgent(getAgent(), overviewReads(getSaved(), getAgent()));
      enterAccount(getAgent());
    } else probe.enter(next);
  }

  /**
   * The account of an overview that opens: a result in the store (read or failed) is shown as it is and nothing starts; a read of every CLI that will
   * still report this one serves (the page shows `reading` until its answer); otherwise this CLI alone is read, as before the store, when it is checked.
   */
  function enterAccount(provider: Provider): void {
    if (!overviewHasAccount(getSaved(), provider) || hasAccountResult(accountStore.getAccounts()[provider])) return;
    accountStore.readOne(provider); // Ignored while a read runs.
  }

  /** `r` on an overview: reads this CLI's account again, when the page shows it and no account read runs. Never while the shell is busy. */
  function refreshAccount(): void {
    const provider = getAgent();
    if (getScreen() !== "agent" || working.current || quitting.current || !overviewHasAccount(getSaved(), provider)) return;
    accountStore.readOne(provider); // Ignored while a read runs: `r` is not listed then.
  }

  /**
   * Asks every CLI that Show usage limits allows for its account (never before the first save, never once Jarbas is quitting, never beside a sync: the
   * callers start it after one). Ignored while an account read runs.
   */
  function readLimits(): void {
    const choice = getSaved();
    if (choice === undefined || quitting.current) return;
    const allowed = choiceSetup(choice);
    accountStore.readAll(ACCOUNT_PROVIDERS.filter((provider) => allows(allowed, "limits", provider)));
  }

  /**
   * Asks again which sessions run, beside whatever else runs. Never before the first save (nothing runs then), never once Jarbas is quitting, and
   * never while a read is in flight: that one serves, so no duplicate starts (it reads the getter, so a key in the same tick sees it).
   */
  function readRunning(): void {
    if (getSaved() === undefined || quitting.current || runningReads.isReading()) return;
    runningReads.refresh();
  }

  /** Home's Enter or digit. Off while the shell is busy, and (through its `blocked`) once Home is no longer the screen. Opening Sessions reads which sessions run, unless a read is in flight. */
  function openArea(id: AreaId): void {
    if (working.current) return;
    if (id === "sessions" && getScreen() !== "sessions") readRunning();
    goTo(id);
  }

  /** Home's Enter on an agent row: that agent's overview. Off while the shell is busy, like an area. */
  function openAgent(provider: Provider): void {
    if (working.current) return;
    setAgent(provider);
    goTo("agent");
  }

  const handoff: Handoff = async (run) => {
    if (quitting.current) throw new Error("Jarbas is quitting");
    updateCheck.current?.abort(); // Nothing may draw while the native CLI has the terminal.
    // No version check, running read, or account read may be alive when the terminal is handed over.
    await Promise.all([probe.stop(), runningReads.stop(), accountStore.stop()]);
    if (quitting.current) throw new Error("Jarbas is quitting");
    await suspendTerminal(run);
    readLimits(); // The terminal is back: the session may have used up some of the limits.
  };

  /**
   * The one open flow, for every target. Busy guard first (`working` is set in the same tick, so a second key that
   * arrives before a render opens nothing). "Here" checks and opens inside `open`; every other target runs the same checks
   * (`prepare`) and then its own last step (`launch`). A refusal is the status as it is. Nothing starts after a quit.
   * Leaving Jarbas keeps the shell busy: nothing may draw after `exit`.
   */
  async function openTarget(id: OpenTargetId, entry: CatalogEntry): Promise<void> {
    // Defence in depth, not reachable today: the list's `blocked`, the menu closing before `pick`, and `openNewTab` already cover it, and no test fails without it.
    if (working.current) return;
    working.current = true;
    // `prepare` and `open` start the provider's own programs (OpenCode's listing and existence check among them): no version check may run next to them.
    probe.abortVersions("unknown");
    accountStore.abort();
    setBusy(STATUS.opening);
    let leaving = false;
    try {
      if (id === "here") {
        setStatus(await open(entry, handoff));
      } else {
        const prepared = await prepare(entry);
        if ("refusal" in prepared) setStatus(prepared.refusal);
        else leaving = await launch(id, entry, prepared);
      }
    } finally {
      if (!leaving) {
        working.current = false;
        setBusy(undefined);
      }
    }
  }

  /** What each target does once its checks passed. True when Jarbas is leaving, so the shell stays busy. */
  async function launch(id: Exclude<OpenTargetId, "here">, entry: CatalogEntry, prepared: LaunchRequest): Promise<boolean> {
    if (id === "here-quit") {
      // Leaves Ink with the command; the CLI starts it once the terminal is free.
      updateCheck.current?.abort();
      // No version check, running read, or account read may be alive when the terminal is handed over.
      await Promise.all([probe.stop(), runningReads.stop(), accountStore.stop()]);
      if (quitting.current) return false;
      // Nothing may draw after this: Ink unmounts at once and the CLI takes the terminal.
      quitting.current = true;
      exit({ launch: prepared } satisfies TuiResult);
      return true;
    }
    // A terminal's action keeps the terminal with Jarbas and the list on screen: no handoff, nothing to wait for but the other program.
    if (quitting.current) return false;
    const action = terminals.flatMap((terminal) => terminal.actions).find((candidate) => candidate.id === id);
    // Every row but the two here ones comes from an action of `terminals`, so this always finds one.
    if (action === undefined) return false;
    const { command } = prepared;
    setStatus(await action.open({ command, native: { cwd: command.cwd, provider: entry.provider, id: entry.nativeSessionId, cliPath: command.command } }));
    return false;
  }

  /** A menu row was confirmed: the menu closes, then the jump row jumps (after a fresh read) and every other row opens a copy. */
  function pick(item: MenuItem): void {
    const open = getMenu();
    if (!open) return;
    showMenu(undefined);
    if (item.id === "jump") void jumpFromMenu(open.entry);
    else void openTarget(item.id, open.entry);
  }

  /** `o`: the menu for `entry`, with the jump row first when it has a running mark right now. Only the jump row reads or jumps; the others open a copy as ever. */
  function openMenu(entry: CatalogEntry): void {
    if (blocked() || working.current) return;
    const targets = openTargets(terminals);
    showMenu({ entry, targets: markedRunning(entry) ? withJump(targets) : targets });
  }

  /** Shift+Enter: the first available new-tab target (through the running check, as Enter), or a fixed status when there is none. */
  function openNewTab(entry: CatalogEntry): void {
    if (blocked() || working.current) return;
    const target = newTabTarget(openTargets(terminals), newTabOrder(terminals));
    if (target) openChecked(target.id, entry);
    else setStatus(STATUS.noNewTab);
  }

  /** True when the saved choice shows the marks and `entry` has one. It reads the getters, so a key in the same tick sees what the last one left. */
  function markedRunning(entry: CatalogEntry): boolean {
    const choice = getSaved();
    return choice !== undefined && allows(choiceSetup(choice), "running", "claude-code") && runningPid(entry, runningReads.getSessions()) !== undefined;
  }

  /**
   * Enter, Ctrl+Enter, and Shift+Enter in the list. A session without a running mark opens as it always did. One with a mark is decided first
   * (`decide`). The `o` menu never comes here: its rows open a copy without asking on purpose, and its jump row (only for a session with a mark) has its own flow (`jumpFromMenu`), which never asks.
   */
  function openChecked(id: OpenTargetId, entry: CatalogEntry): void {
    if (blocked() || working.current) return;
    if (markedRunning(entry)) void decide(id, entry);
    else void openTarget(id, entry);
  }

  /**
   * Runs `step` busy from the first moment (`working` is set in the same tick, so a second key does nothing), with the looking status and its spinner,
   * and gives it the signal that quit and Escape abort. It gives back what `step` returns, or undefined when Jarbas quit or the user cancelled meanwhile:
   * nothing goes on after either. A cancel has already freed the shell (`cancelDecision`), so a step that ends late leaves the shell alone.
   */
  async function whileReading<T>(step: (signal: AbortSignal) => Promise<T | undefined>): Promise<T | undefined> {
    working.current = true;
    setBusy(STATUS.looking);
    const controller = new AbortController();
    deciding.current = controller;
    let result: T | undefined;
    try {
      result = await step(controller.signal);
    } finally {
      if (deciding.current === controller) {
        deciding.current = undefined;
        if (!quitting.current) {
          working.current = false;
          setBusy(undefined);
        }
      }
    }
    return quitting.current || controller.signal.aborted ? undefined : result;
  }

  /**
   * Escape while a decision runs: it ends at once. Its read and its jump are aborted (their programs are stopped by `runBounded`), the shell is free,
   * and the status says so; a step that answers late shows nothing and opens nothing (`whileReading`). Escape at any other time does nothing here.
   * `working` is released a microtask later, not now: the screen handlers that get this same Escape (or a key written right behind it) still see the
   * shell busy, so the list never also takes it as "go Home".
   */
  function cancelDecision(): void {
    const controller = deciding.current;
    if (controller === undefined || quitting.current) return;
    deciding.current = undefined;
    controller.abort();
    runningReads.abort();
    setBusy(undefined);
    setStatus(STATUS.cancelled);
    queueMicrotask(() => { if (deciding.current === undefined && !quitting.current) working.current = false; });
  }

  // The shell's own keys, on every screen: Ctrl+C quits, and Escape cancels a decision on a running session while one runs.
  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
    else if (key.escape) cancelDecision();
  });

  /**
   * Enter on a session marked as running. Busy with the looking status, and Escape cancels it (`whileReading`). One fresh read first: when the session no longer runs (or the read
   * fails), it opens as before. When it runs, the jump switches to it where Jarbas can reach it (the status says how that went, and Jarbas stays where it
   * is); otherwise the question asks before a second copy opens. Nothing goes on after a quit.
   */
  async function decide(id: OpenTargetId, entry: CatalogEntry): Promise<void> {
    const next = await whileReading((signal) => decideRunning(entry, signal));
    if (next === "open") void openTarget(id, entry);
    else if (next === "ask") setConfirm({ id, entry });
  }

  /**
   * The read and the jump that Enter and the menu's jump row share: one fresh read, then, when the session still runs, the jump. `gone` is a session that
   * no longer runs or a read that failed. Undefined when Jarbas quit meanwhile. The process ID lives only here.
   */
  async function readThenJump(entry: CatalogEntry, signal: AbortSignal): Promise<"gone" | JumpOutcome | undefined> {
    const fresh = await runningReads.fresh();
    // An aborted read answers undefined, which is not "gone": after a quit or a cancel nothing goes on.
    if (quitting.current || signal.aborted) return undefined;
    const pid = fresh === undefined ? undefined : runningPid(entry, fresh);
    if (pid === undefined) return "gone";
    const outcome = jump === undefined ? "unreachable" : await jump(pid, signal);
    return quitting.current || signal.aborted ? undefined : outcome;
  }

  /** The status for a jump that ended: switched or failed. */
  const jumpStatus = (outcome: "switched" | "failed"): string => (outcome === "switched" ? STATUS.switched : STATUS.switchFailed);

  /** What Enter on a running session comes to: open as before, ask first, or nothing more (switched, failed, or quitting). */
  async function decideRunning(entry: CatalogEntry, signal: AbortSignal): Promise<"open" | "ask" | undefined> {
    const result = await readThenJump(entry, signal);
    if (result === undefined) return undefined;
    if (result === "gone") return "open";
    if (result === "unreachable") return "ask";
    setStatus(jumpStatus(result));
    return undefined;
  }

  /**
   * The menu's jump row: the same read and jump as Enter (`readThenJump`), but it only ever says what happened, as a status: it opens nothing and asks nothing
   * (the other rows are the way to open a copy). A session that no longer runs, and a place Jarbas cannot reach, have a status of their own.
   */
  async function jumpFromMenu(entry: CatalogEntry): Promise<void> {
    const result = await whileReading((signal) => readThenJump(entry, signal));
    if (result === undefined) return;
    if (result === "gone") setStatus(STATUS.notRunning);
    else if (result === "unreachable") setStatus(STATUS.cannotSwitch);
    else setStatus(jumpStatus(result));
  }

  /** The answer to the running question: Yes opens as Enter did before; No does nothing. Off while the shell is busy or the question is gone. */
  function answerRunning(answer: string): void {
    const pending = getConfirm();
    if (pending === undefined || working.current) return;
    setConfirm(undefined);
    if (answer === "yes") void openTarget(pending.id, pending.entry);
  }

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
      const result = data.notices.length > 0 ? data.notices : explicit && getScreen() === "sessions" ? [STATUS.synced] : [];
      setStatus(joinNotices([...lead, ...result]));
      setSyncing(syncState(data.sync, data.notices));
    } catch {
      setStatus(STATUS.reloadFailed);
      setSyncing({ kind: "skipped", text: STATUS.reloadFailed });
    } finally {
      working.current = false;
      reloading.current = undefined;
      setBusy(undefined);
    }
    // Only now, after the sync has ended (whatever it came to) and never when Jarbas is quitting: no version check or account read runs next to the
    // sync (it starts `codex app-server` too).
    if (quitting.current) return;
    if (rerunVersions) probe.restartVersions();
    if (limits) readLimits();
  }

  /**
   * The start-up sync, right after the first draw: as the refresh after a save (it obeys Sync on start, then the version checks start). The busy state
   * was set from the first render (`startSync`), so this only starts it. Quit waits for it like it waits for a reload.
   */
  const startUp = useEffectEvent(() => {
    if (quitting.current) return;
    reloading.current = reloadAndShow({ versions: true, explicit: false, limits: true, lead: view.fellBack ? [STATUS.noneHere] : [] });
  });
  useEffect(() => {
    if (startSync) startUp();
  }, [startSync]);

  /** With no start-up sync, the accounts are read right after the first draw (`readLimits`: only with a saved setup). Unmounting aborts it (`useAccounts`). */
  const startLimits = useEffectEvent(() => { if (!startSync) readLimits(); });
  useEffect(() => { startLimits(); }, []);

  /**
   * The update check, once, right after the first draw, beside whatever else runs: it never makes the shell busy and never holds a key. Only with a
   * setup saved before this start: on the first start nothing runs before the save. Its result shows only while it was not aborted.
   */
  const startUpdateCheck = useEffectEvent(() => {
    if (updates === undefined || setup === undefined || quitting.current) return;
    const controller = new AbortController();
    updateCheck.current = controller;
    void updates(controller.signal).then((notice) => { if (!controller.signal.aborted && notice) setUpdate(notice); }, () => undefined);
  });
  useEffect(() => {
    startUpdateCheck();
    return () => { updateCheck.current?.abort(); };
  }, []);

  /** The running read, once, right after the first draw, beside the start-up sync (`readRunning`: only with a saved setup). Unmounting aborts it (`useRunning`). */
  const startRunning = useEffectEvent(() => { readRunning(); });
  useEffect(() => { startRunning(); }, []);

  /**
   * `r`: syncs again. It does nothing while a refresh runs, the sync (`working`) or a running read (`isReading`), so a refresh never starts twice.
   * The version checks are aborted first, so none runs next to the sync (it starts provider programs of its own). On Home they then start again from `checking` once the sync has ended, so what is installed is as fresh as the sessions. After a sync started in
   * the list the cells that were still being checked stay `unknown` until Home's `r`: the list's `r` only syncs.
   */
  function resync(rerunVersions: boolean): void {
    if (working.current || runningReads.isReading()) return;
    working.current = true;
    setBusy(STATUS.syncing);
    setSyncing({ kind: "running" });
    probe.abortVersions(rerunVersions ? "checking" : "unknown");
    accountStore.abort(); // The sync starts `codex app-server` too: the accounts are read again once it has ended.
    readRunning(); // Beside the sync, not after it: the marks do not wait for the listing.
    reloading.current = reloadAndShow({ versions: rerunVersions, explicit: true, limits: true });
  }

  /**
   * Enter on the Setup screen: saves, goes to Home, and refreshes it under the new choices (the version checks, and a sync that obeys the sync mode),
   * then reads the accounts once when Show usage limits allows it.
   * Busy from the first moment (`working` is set in the same tick, so a second Enter does nothing, and Home takes no key until the refresh has
   * ended). A save that fails leaves the screen as it is with a fixed failure text. Quit waits for it like it waits for a reload.
   */
  function save(draft: SetupDraft): void {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.saving);
    setSetupNotice(undefined);
    reloading.current = saveAndShow(draft);
  }

  async function saveAndShow({ syncOnStart: mode, checkUpdates: updatesOn, ...choice }: SetupDraft): Promise<void> {
    try {
      await saveSetup(choice, mode, updatesOn);
    } catch {
      working.current = false;
      reloading.current = undefined;
      setBusy(undefined);
      setSetupNotice(SETUP_TEXTS.saveFailed);
      return;
    }
    if (quitting.current) return;
    setSaved(choice);
    optionsNotice.seen();
    setSyncOnStart(mode);
    setCheckUpdates(updatesOn);
    setSyncing({ kind: "running" });
    probe.abortVersions("checking");
    accountStore.abort();
    goTo("home");
    setBusy(STATUS.syncing);
    // Once the refresh has ended (its sync too, when one runs): the accounts are read under the choice just saved (`readLimits`: only with Show usage limits).
    await reloadAndShow({ versions: true, explicit: false, limits: true });
  }

  /**
   * Enter on a turn-on prompt: saves the choice with the page's feature added, stays on the page, and then shows it. Busy, quit, and failure
   * work as in `save`: `working` is set in the same tick (a second Enter does nothing), quit waits for the write, and a failed save leaves the prompt up
   * with the fixed failure text.
   */
  function turnOn(feature: Feature): void {
    const current = getSaved();
    // The prompt's `blocked` already covers a busy shell; this is defence in depth, as in `openTarget`, and no test fails without it.
    if (working.current || current === undefined) return;
    working.current = true;
    setBusy(STATUS.saving);
    setPromptNotice(undefined);
    reloading.current = turnOnAndShow(feature, withFeatureOn(current, feature));
  }

  async function turnOnAndShow(feature: Feature, choice: SetupChoice): Promise<void> {
    try {
      await saveSetup(choice);
    } catch {
      working.current = false;
      reloading.current = undefined;
      setBusy(undefined);
      setPromptNotice(SETUP_TEXTS.saveFailed);
      return;
    }
    if (quitting.current) return;
    setSaved(choice);
    if (feature === "sync") {
      // As `r` in the list: an explicit sync, and the version checks are not run again. The list appears with the sync.
      setSyncing({ kind: "running" });
      probe.abortVersions("unknown");
      accountStore.abort();
      setBusy(STATUS.syncing);
      await reloadAndShow({ versions: false, explicit: true, limits: false });
      return;
    }
    working.current = false;
    reloading.current = undefined;
    setBusy(undefined);
    // Only that area's read starts again (it reads the saved setup itself), and only while the page is still the screen.
    if (getScreen() === feature) {
      probe.leave(feature);
      probe.enter(feature);
    }
  }

  /** True while the shell is busy or another screen is shown: the prompt of `area` then ignores its keys. */
  function promptBlocked(area: AreaId): boolean {
    return getScreen() !== area || working.current;
  }

  /** The prompt a page shows in place of its content, or undefined when it shows its content. */
  function prompt(area: AreaId, kind: PromptKind | undefined): ReactNode {
    const feature = FEATURE_OF_AREA[area];
    if (kind === undefined || feature === undefined) return undefined;
    return (
      <TurnOnPrompt
        feature={feature} kind={kind} height={height ?? rows} width={width ?? columns} active={busy === undefined} notice={promptNotice} progress={busy}
        blocked={() => promptBlocked(area)}
        onConfirm={() => { if (kind === "no-cli") goTo("settings"); else turnOn(feature); }}
        onBack={() => { goTo("home"); }}
      />
    );
  }

  // Derived on every render from the catalog and the last read, so a sync that adds or removes an entry moves its mark at once. A save that unchecks
  // Show running sessions (or Claude Code) hides the marks at once, without a read: the consent rule decides what is shown too.
  const runningShown = saved !== undefined && allows(choiceSetup(saved), "running", "claude-code");
  const runningMarks = runningShown ? runningByEntry(entries, runningReads.sessions) : NO_MARKS;
  // While a read runs `r` is off, and the status says so, with a spinner, unless the shell is busy: then the busy text wins, also with a spinner.
  // Not while the saved choice hides the marks.
  const reading = runningShown && runningReads.reading ? STATUS.reading : undefined;
  // Every busy state shows its text with the spinner: the sync, an open, a save, and the decision on a running session.
  const progress = busy ?? reading;
  // Only the decision on a running session can be cancelled (Escape): its hints then list only that key.
  const cancellable = busy === STATUS.looking;

  const kinds = {
    mcp: promptKind(saved, "mcp"),
    skills: promptKind(saved, "skills"),
    // The stored sessions stay reachable: the list is replaced only when there is none to show.
    sessions: entries.some((item) => !item.missing) ? undefined : promptKind(saved, "sync"),
  };

  // The CLI table of Home, and the row of the agent whose overview is open: the same data, so the two never disagree. There is a row for every agent.
  const inventory = inventoryRows(entries, probe.state);
  const agentRow = inventory.find((row) => row.provider === agent);
  // The overview's account, from the store: only an overview of Claude Code or Codex has one.
  const agentAccount = hasAccountReader(agent)
    ? {
      account: accountStore.accounts[agent], accountReading: accountStore.reading.has(agent), accountsBusy: accountStore.reading.size > 0,
      accountReadAt: accountStore.readAt[agent], accountFailedAt: accountStore.failedAt[agent],
    }
    : {};
  // The usage limit cells of Home's CLI table and the warning on the Sessions status line: only for a CLI that Show usage limits allows under the saved
  // choice, and only shares, reset times, and a failed refresh (never the email or organisation).
  const limitsShown = saved === undefined ? [] : ACCOUNT_PROVIDERS.filter((provider) => allows(choiceSetup(saved), "limits", provider));
  const homeLimits = limitsShown.flatMap((provider) => {
    const line = homeLimit({ provider, result: accountStore.accounts[provider], failedAt: accountStore.failedAt[provider] }, new Date(), timeZone);
    return line === undefined ? [] : [line];
  });

  return (
    <>
      <HomeScreen
        rows={inventory}
        sessionCount={entries.filter((entry) => !entry.missing).length}
        runningCount={runningMarks.size}
        sync={syncing}
        height={height ?? rows}
        width={width ?? columns}
        timeZone={timeZone}
        update={update}
        newOptions={optionsNotice.shown}
        limits={homeLimits}
        reading={reading}
        refreshing={runningReads.reading}
        active={busy === undefined}
        hidden={screen !== "home"}
        blocked={() => getScreen() !== "home" || working.current}
        onOpenArea={openArea}
        onOpenAgent={openAgent}
        onReload={() => { resync(true); }}
        onQuit={quit}
      />
      <SessionList
        entries={entries}
        running={runningMarks}
        scope={{ folder: scope.folder, global: view.global }}
        height={height ?? rows}
        width={width ?? columns}
        home={home}
        timeZone={timeZone}
        status={status}
        progress={progress}
        limits={homeLimits}
        refreshing={runningReads.reading}
        active={busy === undefined}
        cancel={cancellable}
        menu={menu && { targets: menu.targets, onPick: pick, onClose: () => { showMenu(undefined); } }}
        hidden={screen !== "sessions" || kinds.sessions !== undefined || confirm !== undefined}
        blocked={() => blocked() || working.current}
        onOpen={(entry) => { openChecked("here", entry); }}
        onOpenMenu={openMenu}
        onOpenAndQuit={(entry) => { openChecked("here-quit", entry); }}
        onOpenNewTab={openNewTab}
        onHome={() => { if (!blocked()) goTo("home"); }}
        onReload={() => { if (!blocked()) resync(false); }}
      />
      {screen === "settings" && (
        <SetupScreen
          initial={{ ...(saved ?? defaultChoice(installed)), syncOnStart, checkUpdates }} installed={installed} first={saved === undefined}
          height={height ?? rows} width={width ?? columns} active={busy === undefined} notice={setupNotice} progress={busy}
          blocked={() => getScreen() !== "settings" || working.current}
          onSave={save} onLeave={() => { goTo("home"); }} onQuit={quit}
        />
      )}
      {screen === "sessions" && prompt("sessions", kinds.sessions)}
      {screen === "sessions" && kinds.sessions === undefined && confirm !== undefined && (
        <ConfirmDialog
          {...ALREADY_RUNNING_TEXT} options={ALREADY_RUNNING_OPTIONS} initial={ALREADY_RUNNING_INITIAL}
          height={height ?? rows} width={width ?? columns} active={busy === undefined}
          blocked={() => getScreen() !== "sessions" || getConfirm() === undefined || working.current}
          onChoose={answerRunning} onBack={() => { setConfirm(undefined); }} backLabel="cancel"
        />
      )}
      {screen === "mcp" && (prompt("mcp", kinds.mcp) ?? (
        <McpScreen view={mcpView(probe.state.mcp)} height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "mcp"} onClose={() => { goTo("home"); }} />
      ))}
      {screen === "skills" && (prompt("skills", kinds.skills) ?? (
        <SkillsScreen view={skillsView(probe.state.skills)} height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "skills"} onClose={() => { goTo("home"); }} />
      ))}
      {screen === "agent" && agentRow !== undefined && (
        <AgentScreen
          overview={agentOverview({ row: agentRow, saved, mcp: probe.state.mcp, skills: probe.state.skills, ...agentAccount, timeZone })}
          height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "agent"} onClose={() => { goTo("home"); }} onRefresh={refreshAccount}
        />
      )}
    </>
  );
}
