import { detectCli } from "../providers/cli-detect.js";
import type { Terminal, TerminalDeps } from "./terminal.js";
import { TMUX_PROGRAM, createTmuxOpener, detectTmux } from "./tmux.js";
import type { OpenInTmux, TmuxAvailability } from "./tmux.js";

/** The tmux terminal: its availability keeps the detected path and the pane, which the jump to a running session reads. */
export interface TmuxTerminal extends Terminal {
  id: "tmux";
  availability: TmuxAvailability;
}

/** The tmux terminal over an availability decided before and its opener: a new window (Shift+Enter's) and a new split. Pure. */
export function tmuxTerminal(availability: TmuxAvailability, open: OpenInTmux): TmuxTerminal {
  return {
    id: "tmux",
    displayName: "tmux",
    availability,
    actions: [
      { id: "tmux-window", label: "New tmux window", open: ({ command }) => open(command, "window") },
      { id: "tmux-split", label: "New tmux split", open: ({ command }) => open(command, "split") },
    ],
    newTab: "tmux-window",
  };
}

/**
 * The tmux terminal as the CLI builds it at start: tmux is looked for on PATH (nothing is started) only when the environment says Jarbas runs
 * inside tmux, under the detection timeout, and the opener starts tmux only through the injected spawn.
 */
export async function createTmuxTerminal(deps: TerminalDeps): Promise<TmuxTerminal> {
  const availability = await detectTmux(deps.env, () => detectCli(TMUX_PROGRAM, { env: deps.env }), deps.detectTimeoutMs);
  return tmuxTerminal(availability, createTmuxOpener(availability, deps.tmuxSpawn));
}
