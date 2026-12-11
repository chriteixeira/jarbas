import { OSASCRIPT_PATH, createItermOpener, itermAvailability } from "./iterm.js";
import type { ItermAvailability, OpenInIterm } from "./iterm.js";
import { checkedSelfWords } from "./self-command.js";
import type { Terminal, TerminalDeps } from "./terminal.js";

/** The iTerm2 terminal. */
export interface ItermTerminal extends Terminal {
  id: "iterm";
  availability: ItermAvailability;
}

/**
 * The iTerm2 terminal over an availability decided before and its opener: a new tab (Shift+Enter's) and a new window. The new session starts
 * `jarbas open-native`, so it gets the request that rebuilds the command, never the command itself. Pure.
 */
export function itermTerminal(availability: ItermAvailability, open: OpenInIterm): ItermTerminal {
  return {
    id: "iterm",
    displayName: "iTerm2",
    availability,
    actions: [
      { id: "iterm-tab", label: "New iTerm2 tab", open: ({ native }) => open(native, "tab") },
      { id: "iterm-window", label: "New iTerm2 window", open: ({ native }) => open(native, "window") },
    ],
    newTab: "iterm-tab",
  };
}

/**
 * The iTerm2 terminal as the CLI builds it at start. osascript is looked for only on macOS inside iTerm2, and the files that start Jarbas again
 * only when the terminal is available. The opener starts osascript only through the injected spawn, with Jarbas's own `PATH` in the payload.
 */
export async function createItermTerminal(deps: TerminalDeps): Promise<ItermTerminal> {
  const { platform, env } = deps;
  const candidate = itermAvailability({ platform, env, osascriptExists: true });
  const availability = candidate.available ? itermAvailability({ platform, env, osascriptExists: await deps.isFile(OSASCRIPT_PATH) }) : candidate;
  const selfWords = availability.available ? await checkedSelfWords(deps.self, deps.isFile) : undefined;
  return itermTerminal(availability, createItermOpener(availability, selfWords, deps.osascriptSpawn, env.PATH));
}
