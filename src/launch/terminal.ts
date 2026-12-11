import type { ResumeCommand } from "./command.js";
import { createItermTerminal } from "./iterm-terminal.js";
import type { OsascriptSpawn } from "./iterm.js";
import type { NativeRequest } from "./native-payload.js";
import type { SelfInvocation } from "./self-command.js";
import { createTmuxTerminal } from "./tmux-terminal.js";
import type { TmuxSpawn } from "./tmux.js";

/** The terminals Jarbas can open a session in, beside the one it runs in. */
export type TerminalId = "tmux" | "iterm";

/** Whether a terminal can be used now, or the fixed reason it cannot (never a path or a session ID). */
export type Availability = { available: true } | { available: false; reason: string };

/** The id of one way a terminal opens a session: the terminal's id, a dash, and the way (`tmux-window`, `iterm-tab`). */
export type TerminalActionId = `${TerminalId}-${string}`;

/** An open whose checks passed, in both shapes a terminal may need: the command to start, and the request `open-native` rebuilds it from. */
export interface OpenRequest {
  command: ResumeCommand;
  native: NativeRequest;
}

/** One way a terminal opens a session: one row of the "Open in" menu. */
export interface TerminalAction {
  id: TerminalActionId;
  /** The text shown in the menu. Fixed. */
  label: string;
  /** Opens a checked request without handing over the terminal and resolves with one fixed status line. Never throws. */
  open: (request: OpenRequest) => Promise<string>;
}

/** A terminal Jarbas can open a session in: its rows of the "Open in" menu, and whether they can be used. */
export interface Terminal {
  id: TerminalId;
  displayName: string;
  /** Decided once at start. Every action of an unavailable terminal is shown with its reason and never confirmed. */
  availability: Availability;
  /** The actions in menu order. */
  actions: readonly TerminalAction[];
  /** The action Shift+Enter uses, when this terminal has a new tab. */
  newTab?: TerminalActionId;
}

/** The terminals in menu order, which is also the order Shift+Enter tries them in: a tmux window first (Jarbas runs inside tmux), else an iTerm2 tab. */
export const TERMINAL_ORDER: readonly TerminalId[] = ["tmux", "iterm"];

/** What the terminals are detected and built with. The spawns are injected: no terminal file imports a spawn module. */
export interface TerminalDeps {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** True when the path is an existing regular file. */
  isFile: (file: string) => Promise<boolean>;
  /** How the running Jarbas was started, for a terminal that starts it again (`open-native`). */
  self: SelfInvocation;
  /** The timeout of a detection on PATH. */
  detectTimeoutMs: number;
  tmuxSpawn: TmuxSpawn;
  osascriptSpawn: OsascriptSpawn;
}

/** Detects one terminal (on PATH and in the environment, starting nothing) and builds it with its opener. */
export type TerminalFactory = (deps: TerminalDeps) => Promise<Terminal>;

/**
 * The factory of each terminal. A `Record`, so a new id fails to compile until it has one. `satisfies` keeps each factory's own result type,
 * which the jump to a running session reads (it is not built from the list yet).
 */
export const TERMINAL_FACTORIES = {
  tmux: createTmuxTerminal,
  iterm: createItermTerminal,
} satisfies Record<TerminalId, TerminalFactory>;

/** A terminal as its factory built it, told apart by `id`. */
export type BuiltTerminal = Awaited<ReturnType<(typeof TERMINAL_FACTORIES)[TerminalId]>>;

/** Every terminal in `TERMINAL_ORDER`, detected at the same time, each factory started in that order. */
export function createTerminals(deps: TerminalDeps): Promise<BuiltTerminal[]> {
  return Promise.all(TERMINAL_ORDER.map((id) => TERMINAL_FACTORIES[id](deps)));
}
