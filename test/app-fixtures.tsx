import { EventEmitter } from "node:events";
import { vi } from "vitest";
import { createOpener, createPreparer } from "../src/launch/open.js";
import type { LauncherDeps } from "../src/launch/open.js";
import type { ResumeCommand } from "../src/launch/command.js";
import type { ChildOutcome } from "../src/launch/spawn.js";
import { tmuxAvailability } from "../src/launch/tmux.js";
import type { TmuxAvailability } from "../src/launch/tmux.js";
import type { ItermAvailability } from "../src/launch/iterm.js";
import type { CliDetection, SessionLister } from "../src/providers/types.js";

export const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const OPENCODE = "/opt/mirante-test/bin/opencode";
const TMUX = "/opt/mirante-test/bin/tmux";
export const OUTSIDE: TmuxAvailability = { available: false, reason: "not inside tmux" };
export const NOT_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };
export const INSIDE: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });

export function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** The real opener and preparer with a fake spawn, fake detection, and no file system or signal side effects. */
export function opener(overrides: Partial<LauncherDeps> = {}) {
  const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const deps: LauncherDeps = {
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
    spawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...overrides,
  };
  return { spawn, deps, open: createOpener(deps), prepare: createPreparer(deps) };
}
