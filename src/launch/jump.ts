import { within } from "../process/within.js";
import type { ItermAvailability, ItermSelect } from "./iterm.js";
import type { RunningLocation } from "./locate.js";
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
  /** Whether the iTerm2 targets are available (the same check as the "new iTerm2 tab" targets). */
  iterm: ItermAvailability;
  /** Where the process runs (`locateRunning`). */
  locate: (pid: number, signal: AbortSignal) => Promise<RunningLocation | undefined>;
  /** Starts tmux with a full argument array (the tmux spawn module). */
  tmuxSpawn: TmuxSpawn;
  /** Brings the iTerm2 session on a terminal to the front (`selectItermSession`): the word the script printed, or undefined for a failure. */
  selectIterm: (tty: string, signal: AbortSignal) => Promise<ItermSelect | undefined>;
  /** The most the setup read may take (tests). */
  gateTimeoutMs?: number;
}

/** The full tmux command line that selects `pane` (its session, window, and pane) for the current client. */
export function switchArgv(tmuxPath: string, pane: string): string[] {
  return [tmuxPath, "switch-client", "-t", pane];
}

/** The outcome of the iTerm2 select script: found is a switch, no session (or Jarbas's own) is unreachable, anything else failed. */
function itermOutcome(result: ItermSelect | undefined): JumpOutcome {
  if (result === "found") return "switched";
  return result === "missing" || result === "self" ? "unreachable" : "failed";
}

/**
 * The jump of the terminal UI: the gate first, then, only when tmux or iTerm2 can be reached, the search for the place (`locateRunning`: a tmux
 * pane first, then an iTerm2 candidate). A pane gets `tmux switch-client -t <pane>`; an iTerm2 candidate gets the select script. The pane Jarbas
 * runs in and the iTerm2 session it runs in are never a target (`unreachable`). Nothing is kept: the process ID, the terminal, and the pane live
 * only for this call, and what tmux or osascript printed is never shown.
 */
export function createRunningJump(deps: JumpDeps): RunningJump {
  return async (pid, signal) => {
    try {
      if (signal.aborted || (!deps.tmux.available && !deps.iterm.available)) return "unreachable";
      if (await within(deps.allowed, deps.gateTimeoutMs ?? JUMP_GATE_TIMEOUT_MS) !== true || signal.aborted) return "unreachable";
      const location = await deps.locate(pid, signal);
      if (location === undefined || signal.aborted) return "unreachable";
      if (location.kind === "iterm") return itermOutcome(await deps.selectIterm(location.tty, signal));
      if (!deps.tmux.available || location.pane === deps.tmux.pane) return "unreachable";
      return (await deps.tmuxSpawn(switchArgv(deps.tmux.tmuxPath, location.pane))) ? "switched" : "failed";
    } catch {
      return "failed";
    }
  };
}
