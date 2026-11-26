import { useRef, useState } from "react";
import { useApp, useInput, useWindowSize } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { Handoff, OpenSession } from "../launch/open.js";
import { SessionList } from "./session-list.js";

/** What the screen shows: the catalog entries and the notices from the sync that loaded them. */
export interface TuiData {
  entries: CatalogEntry[];
  /** Fixed-text sync notices, shown on the status line. */
  notices: string[];
}

export interface TuiProps extends TuiData {
  /** Syncs again and reads the catalog. Never writes to the terminal: its notices come back as data. */
  reload: () => Promise<TuiData>;
  /** Opens one session in its native CLI and returns one status line. */
  open: OpenSession;
  /** Rows to draw. Defaults to the terminal height; tests pass a small number. */
  height?: number;
  /** Columns to draw. Defaults to the terminal width; tests pass a number. */
  width?: number;
  /** Time zone of the date column. Defaults to the system zone. */
  timeZone?: string;
  /** Home directory, shown as `~` in the Details box. The CLI passes its injected home. */
  home: string;
}

export const STATUS = {
  syncing: "Syncing...",
  opening: "Opening...",
  synced: "Sync finished.",
  reloadFailed: "Sync again failed: the catalog could not be read.",
} as const;

const joinNotices = (notices: string[]): string => notices.join("  ");

/**
 * The shell: it decides which screen is shown (only the session list today), owns the global keys
 * (Ctrl+C quits from anywhere), the status line text, and the slow work (sync, open) that the
 * screen asks for. While that work runs the screen ignores its keys.
 */
export function App({ entries: initialEntries, notices, reload, open, height, width, timeZone, home }: TuiProps) {
  const { exit, suspendTerminal } = useApp();
  const { rows, columns } = useWindowSize();
  const [entries, setEntries] = useState(initialEntries);
  const [status, setStatus] = useState(joinNotices(notices));
  const [busy, setBusy] = useState<string | undefined>(undefined);
  // Set on quit. An open that was still checking when the user quit must not start the CLI afterwards.
  const quitting = useRef(false);
  // Set and checked synchronously by open and sync. `active` only changes after a render, so two
  // keys that arrive in the same tick would otherwise both pass the screen's `isActive` check.
  const working = useRef(false);

  function quit(): void {
    quitting.current = true;
    exit();
  }

  useInput((input, key) => {
    if (key.ctrl && input === "c") quit();
  });

  const handoff: Handoff = async (run) => {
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

  async function resync(): Promise<void> {
    if (working.current) return;
    working.current = true;
    setBusy(STATUS.syncing);
    try {
      const data = await reload();
      setEntries(data.entries);
      setStatus(data.notices.length > 0 ? joinNotices(data.notices) : STATUS.synced);
    } catch {
      setStatus(STATUS.reloadFailed);
    } finally {
      working.current = false;
      setBusy(undefined);
    }
  }

  return (
    <SessionList
      entries={entries}
      height={height ?? rows}
      width={width ?? columns}
      home={home}
      timeZone={timeZone}
      status={busy ?? status}
      active={busy === undefined}
      onOpen={(entry) => { void openEntry(entry); }}
      onReload={() => { void resync(); }}
      onQuit={quit}
    />
  );
}
