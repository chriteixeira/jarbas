import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useApp, useInput, useWindowSize } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import { allows, choiceSetup, defaultChoice } from "../config/setup.js";
import { within } from "../process/within.js";
import { mcpView } from "../inventory/mcp/mcp-view.js";
import { skillsView } from "../inventory/skills/skills-view.js";
import { ACCOUNT_PROVIDERS, hasAccountReader } from "../providers/account.js";
import { inventoryRows } from "../inventory/rows.js";
import type { AreaId } from "./lib/areas.js";
import { FEATURE_OF_AREA, promptKind } from "./lib/turn-on.js";
import type { PromptKind } from "./lib/turn-on.js";
import { TurnOnPrompt } from "./components/turn-on-prompt.js";
import { HomeScreen } from "./screens/home/home-screen.js";
import { homeLimit } from "./lib/limits.js";
import { McpScreen } from "./screens/areas/mcp/mcp-screen.js";
import { newTabOrder, newTabTarget, openTargets, withJump } from "./screens/sessions/open-targets.js";
import type { MenuItem } from "./screens/sessions/open-targets.js";
import type { TuiResult } from "./screens/sessions/result.js";
import { startingView } from "./screens/sessions/scope.js";
import { SessionList } from "./screens/sessions/session-list.js";
import { SkillsScreen } from "./screens/areas/skills/skills-screen.js";
import { RestoreScreen } from "./screens/areas/restore/restore-screen.js";
import { CreateScreen } from "./screens/areas/create/create-screen.js";
import { AgentScreen } from "./screens/agent/agent-screen.js";
import { agentOverview, overviewHasAccount, overviewReads } from "./screens/agent/agent-overview.js";
import { SETUP_TEXTS } from "./screens/setup/setup-items.js";
import { SetupScreen } from "./screens/setup/setup-screen.js";
import { syncState } from "./screens/home/sync-line.js";
import type { SyncState } from "./screens/home/sync-line.js";
import type { UpdateNotice } from "../update/check.js";
import { useInventoryProbe } from "./hooks/use-inventory-probe.js";
import { useAccounts } from "./hooks/use-accounts.js";
import { useLatest } from "./hooks/use-latest.js";
import { useBusy } from "./hooks/use-busy.js";
import { useRunning } from "./hooks/use-running.js";
import { joinNotices, useSync } from "./hooks/use-sync.js";
import { useNavigation } from "./hooks/use-navigation.js";
import { useNewOptions } from "./hooks/use-new-options.js";
import { useOpenFlow } from "./hooks/use-open-flow.js";
import { useRunningDecision } from "./hooks/use-running-decision.js";
import { useSetupSave } from "./hooks/use-setup-save.js";
import { useUpdateCheck } from "./hooks/use-update-check.js";
import { useBackupWork } from "./hooks/use-backup-work.js";
import { runningByEntry } from "./lib/running.js";
import { STATUS_TEXTS } from "./lib/status-texts.js";
import type { TuiProps } from "./app-types.js";
import { ConfirmDialog } from "./components/confirm-dialog.js";
import { ALREADY_RUNNING_INITIAL, ALREADY_RUNNING_OPTIONS, ALREADY_RUNNING_TEXT } from "./screens/sessions/running-texts.js";

// The app's types live in `app-types.ts` (the hooks import them there); they stay importable from here.
export type { TuiData, TuiProps } from "./app-types.js";

/**
 * The longest quit waits for a reload that is writing, so quit cannot hang. It is longer than the 5 second
 * provider listing budget (`LISTER_TIMEOUT_MS`), so a reload that is still listing finishes or times out first.
 */
export const QUIT_WAIT_MS = 6000;

export const STATUS = {
  ...STATUS_TEXTS,
  // The same words as the question's first line: the menu's jump says them as a status, as it asks nothing.
  cannotSwitch: ALREADY_RUNNING_TEXT.lines[0],
} as const;

/** No running mark: before the first answer, and while the saved choice does not allow the read. */
const NO_MARKS: ReadonlyMap<string, never> = new Map<string, never>();

/** The open "Open in" menu: the session it is for and its rows (the jump row first when the session had a running mark as the menu opened). */
interface MenuState {
  entry: CatalogEntry;
  targets: MenuItem[];
}

/**
 * The shell: it decides which screen is shown (Home, or an area: the session list, the MCP servers, or the skills) and whether the "Open
 * in" menu is open (the list's keys are then off and the menu's are on), owns the global keys
 * (Ctrl+C quits from anywhere), the status line text, and the slow work (sync, open) that the
 * screen asks for. While that work runs the screen ignores its keys. It exits with a `TuiResult`
 * when the user opens a session in a way that leaves Jarbas.
 */
export function App({ entries: initialEntries, notices, sync, reload, setup, syncOnMount = false, syncOnStart: storedSyncOnStart, checkUpdates: storedCheckUpdates, updates, newOptions, announce, running, jump, installed, saveSetup, open, prepare, terminals, versions, mcp, skills, accounts, backup, backupCreate, scope, height, width, timeZone, home, quitWaitMs }: TuiProps) {
  const { exit, suspendTerminal } = useApp();
  const { rows, columns } = useWindowSize();
  const [entries, setEntries] = useState(initialEntries);
  // Decided once, from the entries the screen starts with: a later reload never moves the view.
  const [view] = useState(() => startingView(initialEntries, scope));
  const [status, setStatus] = useState(() => joinNotices(view.fellBack ? [STATUS.noneHere, ...notices] : notices));
  // Taken once: the start-up sync runs once, and it is busy from the first draw, so a key that arrives before the effect has run is ignored too.
  const [startSync] = useState(syncOnMount);
  const busy = useBusy(startSync ? "syncing" : undefined);
  // Keys that arrive in the same tick as `o` still reach the list's handlers, which would act on a list that the menu has taken over: they read `getMenu`.
  const [menu, getMenu, showMenu] = useLatest<MenuState | undefined>(undefined);
  // The saved choice. Undefined until the first save: the Setup screen then says so, and starts from the defaults. A page whose feature is off (or with no CLI checked) shows a prompt in
  // place of its content (`promptKind`); the prompt's key handler reads the getter, so a key written in the same tick as a save sees the choice that save made.
  const [saved, getSaved, setSaved] = useLatest(setup);
  // The newer Jarbas that Home shows, once the update check has found one.
  const [update, setUpdate] = useState<UpdateNotice | undefined>(undefined);
  // The options an update turned on, named on Home until a Settings save, and recorded once after the first draw.
  const optionsNotice = useNewOptions(newOptions ?? [], announce);
  // The update check: aborted by the next one, on quit, before a handoff, and on unmount. Not built on the first start, before the setup is saved.
  const updateChecks = useUpdateCheck(setup === undefined ? undefined : updates, setUpdate);
  // What the sync line on Home says.
  const [syncing, setSyncing] = useState<SyncState>(() => (startSync ? { kind: "running" } : syncState(sync, notices)));
  // The version checks (from the first paint, or after the start-up sync, again on `r` at Home) and the MCP servers and Skills reads (when their area, or an agent's overview, opens). See `useInventoryProbe`.
  // No version check runs next to the start-up sync: they start when it has ended (`useSync`).
  const probe = useInventoryProbe(versions, { mcp, skills }, setup !== undefined && !startSync);
  // The accounts of Claude Code and Codex (email and organisation included), in memory until Jarbas quits (`readLimits`, `refreshAccount`, and the overview's read in `useNavigation`).
  const accountStore = useAccounts(accounts);
  // The sessions that run right now, as the last read reported them (`readRunning`).
  const runningReads = useRunning(running);
  // Set on quit. An open that was still checking when the user quit must not start the CLI afterwards.
  const quitting = useRef(false);
  // The Restore page's scan, folder search, and restore, and the Create page's write: busy while each runs, cancelled by Escape, stopped and awaited on quit.
  const backupWork = useBackupWork({ busy, quitting });
  // The screen shown (Jarbas starts on Home, or on Setup before the first save) and the switches between screens. After everything a switch holds or starts; before `useSync`, which reads `getScreen`.
  // The notices are cleared through callbacks: `useSetupSave` (below) takes `goTo`, and owns them.
  const { screen, getScreen, agent, getAgent, goTo, openArea, openAgent, openCreate, openRestore } = useNavigation({
    start: { screen: setup === undefined ? "settings" : "home", agent: "claude-code" },
    saved: { get: getSaved },
    overview: { reads: overviewReads, hasAccount: overviewHasAccount },
    shell: { busy, probe, accounts: accountStore, updates: updateChecks },
    clear: { setupNotice: () => { setupSave.clearSetupNotice(); }, promptNotice: () => { setupSave.clearPromptNotice(); } },
    reads: { readRunning },
  });
  /** True while the "Open in" menu is open or another screen is shown. `blocked` adds the running question, which the decision owns. */
  const listCovered = (): boolean => getMenu() !== undefined || getScreen() !== "sessions";

  // Every sync of the catalog and what follows it: the start-up sync, `r`, and the refresh after a save. Declared here, not beside the other first-draw effects, because `quit` reads it.
  const syncs = useSync({
    reload,
    startUp: { run: startSync, lead: view.fellBack ? [STATUS.noneHere] : [] },
    show: {
      setEntries, setStatus, getScreen,
      syncLine: { running: () => { setSyncing({ kind: "running" }); }, ended: (data) => { setSyncing(syncState(data.sync, data.notices)); }, failed: (text) => { setSyncing({ kind: "skipped", text }); } },
    },
    shell: { busy, probe, accounts: accountStore, running: runningReads, quitting },
    reads: { readLimits, readRunning },
  });
  // The Setup screen's save and a turn-on prompt's: after `useSync`, which they register with. `goTo` clears their notices.
  const setupSave = useSetupSave({
    write: { saveSetup, failedText: SETUP_TEXTS.saveFailed },
    stored: { syncOnStart: storedSyncOnStart, checkUpdates: storedCheckUpdates },
    saved: { get: getSaved, set: setSaved },
    screen: { get: getScreen, goTo },
    shell: { busy, probe, accounts: accountStore, quitting },
    show: { syncLine: { running: () => { setSyncing({ kind: "running" }); } }, optionsSeen: optionsNotice.seen },
    syncs,
  });
  // The one open flow, for every target: the handoff to the native CLI and the return from it, "Here, quit Jarbas after", and the terminals' actions.
  const { openTarget } = useOpenFlow({
    targets: { open, prepare, terminals },
    terminal: { suspend: suspendTerminal, leave: (launch) => { exit({ launch } satisfies TuiResult); } },
    shell: { busy, probe, accounts: accountStore, running: runningReads, updates: updateChecks, quitting },
    show: { setStatus },
    reads: { readLimits },
  });
  // The decision on a session marked as running (Enter in the list, and the menu's jump row): the fresh read, the jump, and the question. It opens through `openTarget`.
  const decision = useRunningDecision({
    targets: { openTarget, jump },
    saved: { get: getSaved },
    list: { covered: listCovered },
    shell: { busy, running: runningReads, quitting },
    show: { setStatus, cannotSwitch: STATUS.cannotSwitch },
  });

  /**
   * Quits. The first quit waits until an account read has ended, its child gone (bounded by `ACCOUNTS_STOP_WAIT_MS`), and, while a reload is
   * writing or a pass of a backup page runs (aborted), for it for at most `QUIT_WAIT_MS`; then it exits. A second quit does not wait.
   */
  function quit(): void {
    updateChecks.stop();
    runningReads.abort();
    decision.abort();
    // Aborted now; resolves once an account child, also one aborted before (a sync, a left overview), is gone (bounded by the stop wait).
    const accountsStopped = accountStore.stop();
    // Aborted now; resolves once the pass has ended, the file it was writing removed.
    const backupStopped = backupWork.stop();
    const pending = syncs.pending();
    if (quitting.current) {
      exit();
      return;
    }
    quitting.current = true;
    const wait = quitWaitMs ?? QUIT_WAIT_MS;
    void Promise.all([accountsStopped, pending && within(() => pending, wait), within(() => backupStopped, wait)]).then(() => { exit(); });
  }

  /** True while the "Open in" menu or the running question is open or another screen is shown, so the list's own callbacks do nothing. */
  const blocked = (): boolean => listCovered() || decision.getConfirm() !== undefined;

  /** `r` on an overview: reads this CLI's account again, when the page shows it and no account read runs. Never while the shell is busy. */
  function refreshAccount(): void {
    const provider = getAgent();
    if (getScreen() !== "agent" || busy.isBusy() || quitting.current || !overviewHasAccount(getSaved(), provider)) return;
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

  /** A menu row was confirmed: the menu closes, then the jump row jumps (after a fresh read) and every other row opens a copy. */
  function pick(item: MenuItem): void {
    const open = getMenu();
    if (!open) return;
    showMenu(undefined);
    if (item.id === "jump") void decision.jumpFromMenu(open.entry);
    else void openTarget(item.id, open.entry);
  }

  /** `o`: the menu for `entry`, with the jump row first when it has a running mark right now. Only the jump row reads or jumps; the others open a copy as ever. */
  function openMenu(entry: CatalogEntry): void {
    if (blocked() || busy.isBusy()) return;
    const targets = openTargets(terminals);
    showMenu({ entry, targets: decision.markedRunning(entry) ? withJump(targets) : targets });
  }

  /** Shift+Enter: the first available new-tab target (through the running check, as Enter), or a fixed status when there is none. */
  function openNewTab(entry: CatalogEntry): void {
    if (blocked() || busy.isBusy()) return;
    const target = newTabTarget(openTargets(terminals), newTabOrder(terminals));
    if (target) decision.openChecked(target.id, entry);
    else setStatus(STATUS.noNewTab);
  }

  // The shell's own keys, on every screen: Ctrl+C quits, and Escape cancels a decision on a running session, or a pass of a backup page, while one runs.
  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
    else if (key.escape) {
      decision.cancelDecision();
      backupWork.cancel();
    }
  });

  /**
   * The update check, once right after the first draw and again each time `goTo` shows Home after another screen (`useUpdateCheck`). Only with a setup saved
   * before this start: on the first start nothing runs before the save.
   */
  const startUpdateCheck = useEffectEvent(() => { updateChecks.start(); });
  useEffect(() => { startUpdateCheck(); }, []);

  /** The running read, once, right after the first draw, beside the start-up sync (`readRunning`: only with a saved setup). Unmounting aborts it (`useRunning`). */
  const startRunning = useEffectEvent(() => { readRunning(); });
  useEffect(() => { startRunning(); }, []);

  /** True while the shell is busy or another screen is shown: the prompt of `area` then ignores its keys. */
  function promptBlocked(area: AreaId): boolean {
    return getScreen() !== area || busy.isBusy();
  }

  /** The prompt a page shows in place of its content, or undefined when it shows its content. */
  function prompt(area: AreaId, kind: PromptKind | undefined): ReactNode {
    const feature = FEATURE_OF_AREA[area];
    if (kind === undefined || feature === undefined) return undefined;
    return (
      <TurnOnPrompt
        feature={feature} kind={kind} height={height ?? rows} width={width ?? columns} active={busy.kind === undefined} notice={setupSave.promptNotice} progress={busy.text}
        blocked={() => promptBlocked(area)}
        onConfirm={() => { if (kind === "no-cli") goTo("settings"); else setupSave.turnOn(feature); }}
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
  const progress = busy.text ?? reading;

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
        active={busy.kind === undefined}
        hidden={screen !== "home"}
        blocked={() => getScreen() !== "home" || busy.isBusy()}
        onOpenArea={openArea}
        onOpenAgent={openAgent}
        onReload={() => { syncs.resync(true); }}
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
        active={busy.kind === undefined}
        cancel={busy.cancellable}
        menu={menu && { targets: menu.targets, onPick: pick, onClose: () => { showMenu(undefined); } }}
        hidden={screen !== "sessions" || kinds.sessions !== undefined || decision.confirm !== undefined}
        blocked={() => blocked() || busy.isBusy()}
        onOpen={(entry) => { decision.openChecked("here", entry); }}
        onOpenMenu={openMenu}
        onOpenAndQuit={(entry) => { decision.openChecked("here-quit", entry); }}
        onOpenNewTab={openNewTab}
        onHome={() => { if (!blocked()) goTo("home"); }}
        onReload={() => { if (!blocked()) syncs.resync(false); }}
      />
      {/* Settings stays mounted, hidden, while the Create or Restore page it opened is shown: its choices not saved yet and its selection are there on the way back. */}
      {(screen === "settings" || screen === "create" || screen === "restore") && (
        <SetupScreen
          initial={{ ...(saved ?? defaultChoice(installed)), syncOnStart: setupSave.syncOnStart, checkUpdates: setupSave.checkUpdates }} installed={installed} first={saved === undefined}
          height={height ?? rows} width={width ?? columns} active={busy.kind === undefined} notice={setupSave.setupNotice} progress={busy.text}
          hidden={screen !== "settings"} blocked={() => getScreen() !== "settings" || busy.isBusy()}
          onSave={setupSave.save} onLeave={() => { goTo("home"); }} onOpenCreate={openCreate} onOpenRestore={openRestore} onQuit={quit}
        />
      )}
      {screen === "sessions" && prompt("sessions", kinds.sessions)}
      {screen === "sessions" && kinds.sessions === undefined && decision.confirm !== undefined && (
        <ConfirmDialog
          {...ALREADY_RUNNING_TEXT} options={ALREADY_RUNNING_OPTIONS} initial={ALREADY_RUNNING_INITIAL}
          height={height ?? rows} width={width ?? columns} active={busy.kind === undefined}
          blocked={() => getScreen() !== "sessions" || decision.getConfirm() === undefined || busy.isBusy()}
          onChoose={decision.answerRunning} onBack={decision.closeQuestion} backLabel="cancel"
        />
      )}
      {screen === "mcp" && (prompt("mcp", kinds.mcp) ?? (
        <McpScreen view={mcpView(probe.state.mcp)} height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "mcp"} onClose={() => { goTo("home"); }} />
      ))}
      {screen === "skills" && (prompt("skills", kinds.skills) ?? (
        <SkillsScreen view={skillsView(probe.state.skills)} height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "skills"} onClose={() => { goTo("home"); }} />
      ))}
      {screen === "create" && (
        <CreateScreen
          create={backupCreate} run={backupWork.run} home={home} timeZone={timeZone} height={height ?? rows} width={width ?? columns} active={busy.kind === undefined}
          progress={busy.text} blocked={() => getScreen() !== "create" || busy.isBusy()} onClose={() => { goTo("settings"); }}
        />
      )}
      {screen === "restore" && (
        <RestoreScreen
          backup={backup} run={backupWork.run} home={home} height={height ?? rows} width={width ?? columns} active={busy.kind === undefined} progress={busy.text}
          blocked={() => getScreen() !== "restore" || busy.isBusy()} onClose={() => { goTo("settings"); }}
        />
      )}
      {screen === "agent" && agentRow !== undefined && (
        <AgentScreen
          overview={agentOverview({ row: agentRow, saved, mcp: probe.state.mcp, skills: probe.state.skills, ...agentAccount, timeZone })}
          height={height ?? rows} width={width ?? columns} blocked={() => getScreen() !== "agent"} onClose={() => { goTo("home"); }} onRefresh={refreshAccount}
        />
      )}
    </>
  );
}
