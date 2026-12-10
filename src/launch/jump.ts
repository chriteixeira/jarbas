import { within } from "../process/within.js";
import type { PaneLocation } from "./locate.js";
import type { TmuxAvailability, TmuxSpawn } from "./tmux.js";

/** What a jump to a running session came to: switched to it, tried and failed, or no place Jarbas can reach (the caller then asks first). */
export type JumpOutcome = "switched" | "failed" | "unreachable";

/** Switches to the place where the process `pid` runs, if Jarbas can reach it. Never rejects. After `signal` is aborted nothing more starts. */
export type RunningJump = (pid: number, signal: AbortSignal) => Promise<JumpOutcome>;

/** The most the setup read before a jump may take, in milliseconds. A slower one allows nothing. */
export const JUMP_GATE_TIMEOUT_MS = 2000;

export interface JumpDeps {
  /** True when the saved setup allows Show running sessions (`allows(setup, "running", "claude-code")`), read from the config at the start of every jump. */
  allowed: () => Promise<boolean>;
  /** Whether Jarbas runs inside tmux with tmux found, and its own pane. */
  tmux: TmuxAvailability;
  /** Where the process runs (`locatePane`). */
  locate: (pid: number, signal: AbortSignal) => Promise<PaneLocation | undefined>;
  /** Starts tmux with a full argument array (the tmux spawn module). */
  tmuxSpawn: TmuxSpawn;
  /** The most the setup read may take (tests). */
  gateTimeoutMs?: number;
}

/** The full tmux command line that selects `pane` (its session, window, and pane) for the current client. */
export function switchArgv(tmuxPath: string, pane: string): string[] {
  return [tmuxPath, "switch-client", "-t", pane];
}

/**
 * The jump of the terminal UI: the gate first, then only inside tmux the search for the pane, then `tmux switch-client -t <pane>`. The pane Jarbas
 * runs in is never a target (`unreachable`). Nothing is kept: the process ID and the pane live only for this call, and what tmux printed is never seen.
 */
export function createRunningJump(deps: JumpDeps): RunningJump {
  return async (pid, signal) => {
    try {
      if (signal.aborted || !deps.tmux.available) return "unreachable";
      if (await within(deps.allowed, deps.gateTimeoutMs ?? JUMP_GATE_TIMEOUT_MS) !== true || signal.aborted) return "unreachable";
      const location = await deps.locate(pid, signal);
      if (location === undefined || location.pane === deps.tmux.pane || signal.aborted) return "unreachable";
      return (await deps.tmuxSpawn(switchArgv(deps.tmux.tmuxPath, location.pane))) ? "switched" : "failed";
    } catch {
      return "failed";
    }
  };
}
