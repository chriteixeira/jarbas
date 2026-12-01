import { EventEmitter } from "node:events";
import { vi } from "vitest";
import { render } from "ink-testing-library";
import { createOpener, createPreparer } from "../src/launch/open.js";
import type { LauncherDeps, OpenSession, PrepareOpen } from "../src/launch/open.js";
import type { ResumeCommand } from "../src/launch/command.js";
import type { ChildOutcome } from "../src/launch/spawn.js";
import { tmuxAvailability } from "../src/launch/tmux.js";
import type { OpenInTmux, TmuxAvailability } from "../src/launch/tmux.js";
import type { ItermAvailability, OpenInIterm } from "../src/launch/iterm.js";
import type { CliDetection, SessionLister } from "../src/providers/types.js";
import { App } from "../src/tui/app.js";
import type { TuiData, TuiProps } from "../src/tui/app.js";
import { GLOBAL_SCOPE } from "./tui-fixtures.js";

export const CLAUDE = "/opt/mirante-test/bin/claude";
export const CODEX = "/opt/mirante-test/bin/codex";
export const OPENCODE = "/opt/mirante-test/bin/opencode";
export const TMUX = "/opt/mirante-test/bin/tmux";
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

/** The whole app over fakes: 8 rows, 80 columns, the whole machine, no tmux, no iTerm2. */
export function draw(props: Partial<TuiProps> = {}) {
  const reload = vi.fn(async (): Promise<TuiData> => ({ entries: props.entries ?? [], notices: [] }));
  const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
  const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "the test did not expect a check" }));
  const openTmux = vi.fn<OpenInTmux>(async () => "the test did not expect a tmux open");
  const openIterm = vi.fn<OpenInIterm>(async () => "the test did not expect an iTerm2 open");
  const view = render(<App entries={[]} notices={[]} reload={reload} open={open} prepare={prepare} tmux={OUTSIDE} openTmux={openTmux} iterm={NOT_ITERM} openIterm={openIterm} inventory={async () => undefined} height={8} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const selected = (): string => /^│ > .*$/m.exec(frame())?.[0] ?? "";
  return { ...view, reload, open, prepare, openTmux, openIterm, frame, selected };
}
