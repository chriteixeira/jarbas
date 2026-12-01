import { useEffect, useRef, useState } from "react";
import { useApp, useInput, useWindowSize } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { Handoff, OpenSession, PrepareOpen } from "../launch/open.js";
import type { ItermAvailability, ItermMode, OpenInIterm } from "../launch/iterm.js";
import type { OpenInTmux, TmuxAvailability, TmuxMode } from "../launch/tmux.js";
import { VERSION_STOP_WAIT_MS } from "../inventory/check.js";
import { applyUpdate, failUnsettled, inventoryRows, NO_PROBE } from "../inventory/rows.js";
import type { ProbeState } from "../inventory/rows.js";
import type { InventoryProbe } from "../inventory/probe.js";
import { InventoryScreen } from "./inventory-screen.js";
import { newTabTarget, openTargets } from "./open-targets.js";
import type { OpenTarget, OpenTargetId } from "./open-targets.js";
import type { TuiResult } from "./result.js";
import { startingView } from "./scope.js";
import type { ScopeStart } from "./scope.js";
import { SessionList } from "./session-list.js";

/** What the screen shows: the catalog entries and the notices from the sync that loaded them. */
export interface TuiData {
  entries: CatalogEntry[];
  /** Notices from the sync that loaded the entries, shown on the status line. A sync that could not run at all (the config or the catalog) is one of the fixed `SYNC_ERROR_TEXTS`, never the error's message, which can carry a file path. */
  notices: string[];
}

export interface TuiProps extends TuiData {
  /** Syncs again and reads the catalog. Never writes to the terminal: its notices come back as data. */
  reload: () => Promise<TuiData>;
  /** Opens one session in its native CLI and returns one status line. */
  open: OpenSession;
  /** Runs the checks of an open without starting anything: for "Here, quit Mirante after", which opens after the screen is gone. */
  prepare: PrepareOpen;
  /** Whether the tmux targets can be used, decided once at start from the environment and tmux detection. */
  tmux: TmuxAvailability;
  /** Starts a checked command in a new tmux window or split, without handing over the terminal, and returns one status line. */
  openTmux: OpenInTmux;
  /** Whether the iTerm2 targets can be used, decided once at start from the platform, the environment, and osascript. */
  iterm: ItermAvailability;
  /** Asks iTerm2 for a new tab or window that resumes a checked request, without handing over the terminal, and returns one status line. */
  openIterm: OpenInIterm;
  /** Starts the inventory checks (program found, version) and reports each result as it arrives. Called every time the Inventory screen opens. Never rejects. */
  inventory: InventoryProbe;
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

/** Resolves when `task` settles or after `milliseconds`, whichever comes first. `task` must not reject. */
function settledWithin(task: Promise<void>, milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds);
    void task.then(() => { clearTimeout(timer); resolve(); });
  });
}

export const STATUS = {
  syncing: "Syncing...",
  opening: "Opening...",
  synced: "Sync finished.",
  reloadFailed: "Sync again failed: the catalog could not be read.",
  noNewTab: "No new-tab target is available here.",
  noneHere: "No sessions in this folder, so all sessions are shown.",
} as const;

const joinNotices = (notices: string[]): string => notices.join("  ");

/** The open "Open in" menu: the session it is for and its targets. */
interface MenuState {
  entry: CatalogEntry;
  targets: OpenTarget[];
}

/**
 * The shell: it decides which screen is shown (the session list, or the Inventory on top of it) and whether the "Open
 * in" menu is open (the list's keys are then off and the menu's are on), owns the global keys
 * (Ctrl+C quits from anywhere), the status line text, and the slow work (sync, open) that the
 * screen asks for. While that work runs the screen ignores its keys. It exits with a `TuiResult`
 * when the user opens a session in a way that leaves Mirante.
 */
export function App({ entries: initialEntries, notices, reload, open, prepare, tmux, openTmux, iterm, openIterm, inventory, scope, height, width, timeZone, home, quitWaitMs }: TuiProps) {
  const { exit, suspendTerminal } = useApp();
  const { rows, columns } = useWindowSize();
  const [entries, setEntries] = useState(initialEntries);
  // Decided once, from the entries the screen starts with: a later reload never moves the view.
  const [view] = useState(() => startingView(initialEntries, scope));
  const [status, setStatus] = useState(() => joinNotices(view.fellBack ? [STATUS.noneHere, ...notices] : notices));
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [menu, setMenu] = useState<MenuState | undefined>(undefined);
  // Set and cleared with the menu state, synchronously. Keys that arrive in the same tick as `o` still
  // reach the list's handlers, which would act on a list that the menu has taken over.
  const menuRef = useRef<MenuState | undefined>(undefined);
  // The Inventory screen. The list stays mounted under it (hidden), so its search, selection, scope, and
  // archived toggle are as they were when it closes. The ref is set with the state, in the same tick, so a
  // key that arrives right after `i` does not reach a list that the Inventory has taken over.
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const inventoryRef = useRef(false);
  // What the probe has reported since the screen opened. It is replaced on every open.
  const [probe, setProbe] = useState<ProbeState>(NO_PROBE);
  // Counts the opens and closes. A result of an earlier run is dropped: it must not touch the screen of a later one.
  const probeRun = useRef(0);
  // The run in flight, and the end of the last run. Closing the screen aborts it. A reopen starts only after the
  // aborted run has settled, so at most one run is ever alive (three live children, a bounded number of process
  // listeners), and the terminal is never handed over while a `--version` child started by Mirante is still alive.
  const probeAbort = useRef<AbortController | undefined>(undefined);
  const probeRunning = useRef<Promise<void>>(Promise.resolve());
  // Set on quit. An open that was still checking when the user quit must not start the CLI afterwards.
  const quitting = useRef(false);
  // Set and checked synchronously by open and sync. `active` only changes after a render, so two
  // keys that arrive in the same tick would otherwise both pass the screen's `isActive` check.
  const working = useRef(false);
  // The reload that is running, if any. A reload writes the catalog, so quit waits for it (a short while)
  // instead of ending the process in the middle of the write, which would leave the lock file behind.
  const reloading = useRef<Promise<void> | undefined>(undefined);

  /**
   * Quits. While a reload is writing, the first quit waits for it for at most `QUIT_WAIT_MS` and then exits;
   * a second quit does not wait.
   */
  function quit(): void {
    const pending = reloading.current;
    if (quitting.current || !pending) {
      quitting.current = true;
      exit();
      return;
    }
    quitting.current = true;
    void settledWithin(pending, quitWaitMs ?? QUIT_WAIT_MS).then(() => { exit(); });
  }

  /** True while the "Open in" menu or the Inventory has taken over the list, so the list's own callbacks do nothing. */
  const blocked = (): boolean => menuRef.current !== undefined || inventoryRef.current;

  function showMenu(next: MenuState | undefined): void {
    menuRef.current = next;
    setMenu(next);
  }

  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
  });

  /** Aborts the inventory checks, if any. Safe to call twice. */
  function abortProbe(): void {
    probeAbort.current?.abort();
    probeAbort.current = undefined;
  }

  /**
   * Aborts the inventory checks and waits, for at most `VERSION_STOP_WAIT_MS`, until they have ended. Called before the
   * terminal is handed over or Mirante exits with a command: no `--version` child started by Mirante may be alive then.
   * It never rejects (the run's promise has a catch).
   */
  async function stopProbe(): Promise<void> {
    abortProbe();
    await settledWithin(probeRunning.current, VERSION_STOP_WAIT_MS);
  }

  // Unmounting (quit) aborts what is still running, so no check outlives the screen.
  useEffect(() => () => { probeAbort.current?.abort(); }, []);

  const handoff: Handoff = async (run) => {
    if (quitting.current) throw new Error("Mirante is quitting");
    await stopProbe();
    if (quitting.current) throw new Error("Mirante is quitting");
    await suspendTerminal(run);
  };

  async function openEntry(entry: CatalogEntry): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.opening);
    try {
      setStatus(await open(entry, handoff));
    } finally {
      working.current = false;
      setBusy(undefined);
    }
  }

  /** Checks the open, then leaves Ink with the command. The CLI starts it once the terminal is free. */
  async function openAndQuit(entry: CatalogEntry): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.opening);
    let leaving = false;
    try {
      const prepared = await prepare(entry);
      if ("refusal" in prepared) {
        setStatus(prepared.refusal);
      } else {
        await stopProbe(); // No inventory child may be alive when the terminal is handed over.
        if (!quitting.current) {
          // Nothing may draw after this: Ink unmounts at once and the CLI takes the terminal.
          leaving = true;
          quitting.current = true;
          exit({ launch: prepared } satisfies TuiResult);
        }
      }
    } finally {
      if (!leaving) {
        working.current = false;
        setBusy(undefined);
      }
    }
  }

  /**
   * Checks the open like the others, then asks tmux for a new window or split. The terminal stays with
   * Mirante and the list stays on screen, so there is no handoff and nothing to wait for but tmux.
   */
  async function openInTmux(entry: CatalogEntry, mode: TmuxMode): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.opening);
    try {
      const prepared = await prepare(entry);
      if ("refusal" in prepared) setStatus(prepared.refusal);
      else if (!quitting.current) setStatus(await openTmux(prepared.command, mode));
    } finally {
      working.current = false;
      setBusy(undefined);
    }
  }

  /**
   * Checks the open like the others, then asks iTerm2 (through osascript) for a new tab or window that
   * runs `mirante open-native`. As with tmux the terminal stays with Mirante and the list stays on screen.
   */
  async function openInIterm(entry: CatalogEntry, mode: ItermMode): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.opening);
    try {
      const prepared = await prepare(entry);
      if ("refusal" in prepared) setStatus(prepared.refusal);
      else if (!quitting.current) {
        const { command } = prepared;
        setStatus(await openIterm({ cwd: command.cwd, provider: entry.provider, id: entry.nativeSessionId, cliPath: command.command }, mode));
      }
    } finally {
      working.current = false;
      setBusy(undefined);
    }
  }

  /** Starts one target for one entry: the menu's pick and the list's direct keys both come here. */
  function start(id: OpenTargetId, entry: CatalogEntry): void {
    switch (id) {
      case "here": void openEntry(entry); break;
      case "here-quit": void openAndQuit(entry); break;
      case "tmux-window": void openInTmux(entry, "window"); break;
      case "tmux-split": void openInTmux(entry, "split"); break;
      case "iterm-tab": void openInIterm(entry, "tab"); break;
      case "iterm-window": void openInIterm(entry, "window"); break;
    }
  }

  function pick(target: OpenTarget): void {
    const open = menuRef.current;
    if (!open) return;
    showMenu(undefined);
    start(target.id, open.entry);
  }

  /** Shift+Enter: the first available new-tab target, or a fixed status when there is none. */
  function openNewTab(entry: CatalogEntry): void {
    if (blocked() || working.current) return;
    const target = newTabTarget(openTargets(tmux, iterm));
    if (target) start(target.id, entry);
    else setStatus(STATUS.noNewTab);
  }

  /** `i`: opens the Inventory screen and starts its checks. Off while the menu is open or the shell is busy. */
  function openInventory(): void {
    if (inventoryRef.current || menuRef.current || working.current) return;
    inventoryRef.current = true;
    probeRun.current += 1;
    const run = probeRun.current;
    setProbe(NO_PROBE);
    setInventoryOpen(true);
    const controller = new AbortController();
    probeAbort.current = controller;
    const { signal } = controller;
    // After the previous run has ended. A probe that throws (or rejects) leaves no unhandled rejection; its cells become `unknown`.
    probeRunning.current = probeRunning.current
      .then(() => (signal.aborted ? undefined : inventory((update) => { if (probeRun.current === run) setProbe((state) => applyUpdate(state, update)); }, signal)))
      .catch(() => { if (probeRun.current === run) setProbe(failUnsettled); });
  }

  function closeInventory(): void {
    inventoryRef.current = false;
    probeRun.current += 1; // Drops the results that are still on their way.
    abortProbe(); // Stops the checks that are still running, and starts none that has not started.
    setInventoryOpen(false);
  }

  async function reloadAndShow(): Promise<void> {
    try {
      const data = await reload();
      setEntries(data.entries);
      setStatus(data.notices.length > 0 ? joinNotices(data.notices) : STATUS.synced);
    } catch {
      setStatus(STATUS.reloadFailed);
    } finally {
      working.current = false;
      reloading.current = undefined;
      setBusy(undefined);
    }
  }

  function resync(): void {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.syncing);
    reloading.current = reloadAndShow();
  }

  return (
    <>
      <SessionList
        entries={entries}
        scope={{ folder: scope.folder, global: view.global }}
        height={height ?? rows}
        width={width ?? columns}
        home={home}
        timeZone={timeZone}
        status={busy ?? status}
        active={busy === undefined}
        menu={menu && { targets: menu.targets, onPick: pick, onClose: () => { showMenu(undefined); } }}
        hidden={inventoryOpen}
        blocked={() => blocked() || working.current}
        onOpen={(entry) => { if (!blocked()) void openEntry(entry); }}
        onOpenMenu={(entry) => { if (!blocked() && !working.current) showMenu({ entry, targets: openTargets(tmux, iterm) }); }}
        onOpenAndQuit={(entry) => { if (!blocked()) void openAndQuit(entry); }}
        onOpenNewTab={openNewTab}
        onInventory={openInventory}
        onReload={() => { if (!blocked()) resync(); }}
        onQuit={() => { if (!menuRef.current) quit(); }}
      />
      {inventoryOpen && (
        <InventoryScreen rows={inventoryRows(entries, probe)} height={height ?? rows} width={width ?? columns} timeZone={timeZone} onClose={closeInventory} onQuit={quit} />
      )}
    </>
  );
}
