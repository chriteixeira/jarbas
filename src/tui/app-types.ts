import type { CatalogEntry, Provider } from "../catalog/catalog.js";
import type { SetupChoice, SetupOption } from "../config/setup.js";
import type { OpenSession, PrepareOpen } from "../launch/open.js";
import type { Terminal } from "../launch/terminal.js";
import type { RunningJump } from "../launch/jump.js";
import type { McpResult } from "../inventory/mcp/mcp-read.js";
import type { SkillsResult } from "../inventory/skills/skills-read.js";
import type { AccountsRead } from "../inventory/account/accounts-read.js";
import type { AreaRead, VersionProbe } from "../inventory/probe.js";
import type { RunningRead } from "../providers/running.js";
import type { SyncOutcome } from "./screens/home/sync-line.js";
import type { ScopeStart } from "./screens/sessions/scope.js";
import type { UpdateCheck } from "../update/check.js";
import type { AnnounceOptions } from "./hooks/use-new-options.js";
import type { BackupScan, ScanResult } from "../backup/scan.js";
import type { RestoreResult, RestoreSelection } from "../backup/restore.js";
import type { FoundFolders } from "../backup/find-folders.js";
import type { CreateFailure, CreateResult } from "../backup/create.js";

/** What the screen shows: the catalog entries and the notices from the sync that loaded them. */
export interface TuiData {
  entries: CatalogEntry[];
  /** Notices from the sync that loaded the entries, shown on the status line. A sync that could not run at all (the config or the catalog) is one of the fixed `SYNC_ERROR_TEXTS`, never the error's message, which can carry a file path. */
  notices: string[];
  /** What that sync came to, for the sync line on Home. Absent reads as `nothing` ran. The CLI always sets it. */
  sync?: SyncOutcome;
}

/** What a restore pass needs: the backup file, its password, the scan as `scan` returned it (never a copy), and the projects to restore. */
export interface RestoreRequest {
  file: string;
  password: string;
  scan: BackupScan;
  selections: readonly RestoreSelection[];
}

/**
 * The Restore area's reads and writes, by injection. Each never rejects, and the passes end soon after their signal is aborted. Only the
 * user starts them, on that page, after the first save: the password is typed there and passed to each call, never kept here.
 */
export interface BackupRestore {
  /** The folder Jarbas runs in: a backup file typed as a relative path is found from it. */
  cwd: string;
  /** Reads the whole backup and lists the projects a restore can put back. */
  scan: (file: string, password: string, signal: AbortSignal) => Promise<ScanResult>;
  /** Writes the selected projects into the session folders of the CLIs: new files only. */
  restore: (request: RestoreRequest, signal: AbortSignal) => Promise<RestoreResult>;
  /** True when `folder` is a folder on this machine. False on any failure. */
  folderExists: (folder: string) => Promise<boolean>;
  /**
   * Looks under the home folder for folders with these names (`findFolders`): folder names only, a few levels deep, never a skipped or hidden
   * folder. Only after the user answers Yes to the page's question, each time. An aborted search found nothing.
   */
  findFolders: (names: readonly string[], signal: AbortSignal) => Promise<FoundFolders>;
  /** The names of the folders in one folder, for Tab in the typed folder only. None when it cannot be listed. */
  listFolders: (parent: string) => Promise<readonly string[]>;
}

/**
 * The Create page's checks and write of a new backup file, by injection: the same sources, home, and parameters as `jarbas backup create`. Each never
 * rejects, and the write ends soon after its signal is aborted (nothing is written, its partial file removed). Only the user starts them, on that page,
 * after the first save: the password is typed there and passed to the write, never kept here.
 */
export interface BackupCreate {
  /** The folder Jarbas runs in: a backup file typed as a relative path starts from it. */
  cwd: string;
  /** Today, for the name the file step starts with. */
  now: () => Date;
  /** The refusals that need no password (`checkBackup`): the file exists, a `.partial` beside it, no such folder, inside a folder backed up, nothing to back up. */
  check: (file: string) => Promise<CreateFailure | undefined>;
  /** Writes the backup file (`createBackup`). */
  create: (file: string, password: string, signal: AbortSignal) => Promise<CreateResult>;
  /** The labels of the stores a restore can put back, for the disclaimer of a new backup. */
  restorable: readonly string[];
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
  /** The Restore area's scan and restore of a backup file, and the folder check of its projects. Nothing calls them but that page. */
  backup: BackupRestore;
  /** The Create page's checks and write of a new backup file. Nothing calls them but that page. */
  backupCreate: BackupCreate;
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
