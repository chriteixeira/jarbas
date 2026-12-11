import { itermTerminal } from "../src/launch/iterm-terminal.js";
import type { ItermAvailability, OpenInIterm } from "../src/launch/iterm.js";
import type { Terminal } from "../src/launch/terminal.js";
import { tmuxTerminal } from "../src/launch/tmux-terminal.js";
import type { OpenInTmux, TmuxAvailability } from "../src/launch/tmux.js";

/** The openers a terminal list is built with. Left out, an open returns a text that says the test did not expect it. */
export interface FixtureOpeners {
  tmux?: OpenInTmux;
  iterm?: OpenInIterm;
}

/** The built-in terminals in menu order (tmux, then iTerm2) over the given availabilities and openers, as the CLI builds them after detection. */
export function terminalsFor(tmux: TmuxAvailability, iterm: ItermAvailability, openers: FixtureOpeners = {}): Terminal[] {
  return [
    tmuxTerminal(tmux, openers.tmux ?? (async () => "the test did not expect a tmux open")),
    itermTerminal(iterm, openers.iterm ?? (async () => "the test did not expect an iTerm2 open")),
  ];
}

/** Outside tmux and not in iTerm2: every terminal action is unavailable with its fixed reason. */
export const NO_TERMINALS: readonly Terminal[] = terminalsFor({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" });
