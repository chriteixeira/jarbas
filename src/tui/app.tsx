import { useRef, useState } from "react";
import { useApp, useInput, useWindowSize } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { Handoff, LaunchRequest, OpenSession, PrepareOpen } from "../launch/open.js";
import type { ItermAvailability, OpenInIterm } from "../launch/iterm.js";
import type { OpenInTmux, TmuxAvailability } from "../launch/tmux.js";
import { within } from "../process/within.js";
import { mcpView } from "../inventory/mcp-view.js";
import { inventoryRows } from "../inventory/rows.js";
import type { InventoryProbe } from "../inventory/probe.js";
import { InventoryScreen } from "./inventory-screen.js";
import { newTabTarget, openTargets } from "./open-targets.js";
import type { OpenTarget, OpenTargetId } from "./open-targets.js";
import type { TuiResult } from "./result.js";
import { startingView } from "./scope.js";
import type { ScopeStart } from "./scope.js";
import { SessionList } from "./session-list.js";
import { useInventoryProbe } from "./use-inventory-probe.js";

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
  /** Starts the inventory checks (program found, version, MCP servers) and reports each result as it arrives. Called every time the Inventory screen opens. Never rejects. */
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
  // The Inventory screen and its checks. The list stays mounted under the screen (hidden), so its search, selection,
  // scope, and archived toggle are as they were when it closes. See `useInventoryProbe` for the same-tick flag and the one-run rule.
  const probe = useInventoryProbe(inventory);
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
    void within(() => pending, quitWaitMs ?? QUIT_WAIT_MS).then(() => { exit(); });
  }

  /** True while the "Open in" menu or the Inventory has taken over the list, so the list's own callbacks do nothing. */
  const blocked = (): boolean => menuRef.current !== undefined || probe.shownNow();

  function showMenu(next: MenuState | undefined): void {
    menuRef.current = next;
    setMenu(next);
  }

  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
  });

  const handoff: Handoff = async (run) => {
    if (quitting.current) throw new Error("Mirante is quitting");
    await probe.stop(); // No inventory child may be alive when the terminal is handed over.
    if (quitting.current) throw new Error("Mirante is quitting");
    await suspendTerminal(run);
  };

  /**
   * The one open flow, for every target. Busy guard first (`working` is set in the same tick, so a second key that
   * arrives before a render opens nothing). "Here" checks and opens inside `open`; every other target runs the same checks
   * (`prepare`) and then its own last step (`launch`). A refusal is the status as it is. Nothing starts after a quit.
   * Leaving Mirante keeps the shell busy: nothing may draw after `exit`.
   */
  async function openTarget(id: OpenTargetId, entry: CatalogEntry): Promise<void> {
    // Defence in depth, not reachable today: the list's `blocked`, the menu closing before `pick`, and `openNewTab` already cover it, and no test fails without it.
    if (working.current) return;
    working.current = true;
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

  /** What each target does once its checks passed. True when Mirante is leaving, so the shell stays busy. */
  async function launch(id: Exclude<OpenTargetId, "here">, entry: CatalogEntry, prepared: LaunchRequest): Promise<boolean> {
    if (id === "here-quit") {
      // Leaves Ink with the command; the CLI starts it once the terminal is free.
      await probe.stop(); // No inventory child may be alive when the terminal is handed over.
      if (quitting.current) return false;
      // Nothing may draw after this: Ink unmounts at once and the CLI takes the terminal.
      quitting.current = true;
      exit({ launch: prepared } satisfies TuiResult);
      return true;
    }
    // The tmux and iTerm2 targets keep the terminal with Mirante and the list on screen: no handoff, nothing to wait for but the other program.
    if (quitting.current) return false;
    const { command } = prepared;
    switch (id) {
      case "tmux-window": setStatus(await openTmux(command, "window")); break;
      case "tmux-split": setStatus(await openTmux(command, "split")); break;
      case "iterm-tab":
      case "iterm-window":
        setStatus(await openIterm({ cwd: command.cwd, provider: entry.provider, id: entry.nativeSessionId, cliPath: command.command }, id === "iterm-tab" ? "tab" : "window"));
        break;
    }
    return false;
  }

  function pick(target: OpenTarget): void {
    const open = menuRef.current;
    if (!open) return;
    showMenu(undefined);
    void openTarget(target.id, open.entry);
  }

  /** Shift+Enter: the first available new-tab target, or a fixed status when there is none. */
  function openNewTab(entry: CatalogEntry): void {
    if (blocked() || working.current) return;
    const target = newTabTarget(openTargets(tmux, iterm));
    if (target) void openTarget(target.id, entry);
    else setStatus(STATUS.noNewTab);
  }

  /** `i`: opens the Inventory screen and starts its checks. Off while the menu is open or the shell is busy. */
  function openInventory(): void {
    if (menuRef.current || working.current) return;
    probe.show();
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
        hidden={probe.visible}
        blocked={() => blocked() || working.current}
        onOpen={(entry) => { if (!blocked()) void openTarget("here", entry); }}
        onOpenMenu={(entry) => { if (!blocked() && !working.current) showMenu({ entry, targets: openTargets(tmux, iterm) }); }}
        onOpenAndQuit={(entry) => { if (!blocked()) void openTarget("here-quit", entry); }}
        onOpenNewTab={openNewTab}
        onInventory={openInventory}
        onReload={() => { if (!blocked()) resync(); }}
        onQuit={() => { if (!menuRef.current) quit(); }}
      />
      {probe.visible && (
        <InventoryScreen rows={inventoryRows(entries, probe.state)} mcp={mcpView(probe.state.mcp)} height={height ?? rows} width={width ?? columns} timeZone={timeZone} onClose={probe.hide} onQuit={quit} />
      )}
    </>
  );
}
