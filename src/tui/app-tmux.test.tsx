import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { createPreparer } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { createTmuxOpener, tmuxAvailability } from "../launch/tmux.js";
import type { TmuxAvailability, TmuxSpawn } from "../launch/tmux.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ENTER, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, enterArea, cleanupUntilExit, entry, openMenu, press } from "../../test/tui-fixtures.js";
import { terminalsFor } from "../../test/terminal-fixtures.js";
import { App } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const CLAUDE = "/opt/jarbas-test/bin/claude";
const CODEX = "/opt/jarbas-test/bin/codex";
const OPENCODE = "/opt/jarbas-test/bin/opencode";
const TMUX = "/opt/jarbas-test/bin/tmux";
const INSIDE: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const OUTSIDE: TmuxAvailability = { available: false, reason: "not inside tmux" };

function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** The real preparer with fake detection and no file system access, a recording native spawn, and a fake tmux spawn. */
function setup(deps: Partial<LauncherDeps> = {}, tmuxSpawn: TmuxSpawn = async () => true, tmux: TmuxAvailability = INSIDE) {
  const nativeSpawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const tmuxCalls = vi.fn<TmuxSpawn>(tmuxSpawn);
  const launcher: LauncherDeps = {
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
    spawn: nativeSpawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...deps,
  };
  return { nativeSpawn, tmuxCalls, prepare: vi.fn(createPreparer(launcher)), openTmux: createTmuxOpener(tmux, tmuxCalls), tmux };
}

async function draw(items: CatalogEntry[], env: ReturnType<typeof setup>) {
  const open = vi.fn(async () => "the native open ran");
  const props: TuiProps = {
    ...SAVED_SETUP, entries: items, notices: [], reload: async (): Promise<TuiData> => ({ entries: items, notices: [] }), open,
    prepare: env.prepare, terminals: terminalsFor(env.tmux, { available: false, reason: "not in iTerm2" }, { tmux: env.openTmux }), ...NO_PROBES, height: 24, width: 80, timeZone: "UTC", home: "/home/me", scope: GLOBAL_SCOPE,
  };
  const tree = <App {...props} />;
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  await enterArea({ stdin: view.stdin, frame, rerender: view.rerender }, tree);
  const lines = (): string[] => frame().split("\n");
  /** The status line: the one above the key hints. */
  const status = (): string => lines().at(-2) ?? "";
  const running = (): boolean => view.stdin.listenerCount("readable") > 0;
  return { ...view, tree, open, frame, lines, status, running };
}

const alpha = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title: "Alpha", nativeSessionId: "0a1fa000-0000-4000-8000-000000000001", projectPath: "/work/alpha", ...overrides });
const WINDOW = [TMUX, "new-window", "-n", "jarbas", "-c", "/work/alpha", "--", CLAUDE, "--resume", "0a1fa000-0000-4000-8000-000000000001"];
const SPLIT = [TMUX, "split-window", "-h", "-t", "%7", "-c", "/work/alpha", "--", CLAUDE, "--resume", "0a1fa000-0000-4000-8000-000000000001"];

/** The menu is closed, the list is back with its Details box, and Jarbas still takes keys. */
function expectListBack(view: Awaited<ReturnType<typeof draw>>): void {
  expect(view.frame()).toContain("╭─ Details");
  expect(view.frame()).not.toContain("Open in");
  expect(view.running()).toBe(true);
}

describe("App tmux targets", () => {
  it.each<[string, string[], string[], string]>([
    ["New tmux window", ["j", "j", ENTER], WINDOW, "Opened in a new tmux window."],
    ["New tmux split", ["j", "j", "j", ENTER], SPLIT, "Opened in a new tmux split."],
  ])("%s: gives tmux the exact array, closes the menu, keeps Jarbas open on the list with a fixed status", async (_name, keys, argv, text) => {
    const env = setup();
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, ...keys);
    await vi.waitFor(() => { expect(view.frame()).toContain(text); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith(argv);
    expectListBack(view);
    expect(view.lines().at(-1)).toContain("enter open · o open in");
    expect(env.nativeSpawn).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    // The list takes keys again.
    await openMenu(view, "╭─ Open in");
  });

  it("shows the target dim with its reason outside tmux and never starts anything for it", async () => {
    const env = setup({}, async () => true, OUTSIDE);
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "3", ENTER, "4", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("> 4 New tmux split (not inside tmux)"); });
    expect(view.frame()).toContain("╭─ Open in");
    expect(env.prepare).not.toHaveBeenCalled();
    expect(env.tmuxCalls).not.toHaveBeenCalled();
    expect(env.nativeSpawn).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: this session has an ID that Jarbas does not accept."],
  ])("refuses on the status line when %s, starts no tmux, and stays on the list", async (_label, deps, fields, text) => {
    for (const digit of ["3", "4"]) {
      const env = setup(deps);
      const view = await draw([alpha(fields)], env);
      await openMenu(view);
      await press(view.stdin, digit);
      await vi.waitFor(() => { expect(view.frame()).toContain(text); });
      expect(env.tmuxCalls).not.toHaveBeenCalled();
      expect(env.nativeSpawn).not.toHaveBeenCalled();
      expectListBack(view);
      expect(view.status()).not.toMatch(/-x|\/work\/alpha|0a1fa000-0000-4000-8000-000000000001|jarbas-test/);
      view.unmount();
    }
  });

  it.each([["window", "3"]] as const)("opens the %s once when Enter arrives twice in the same tick, because the menu closes at the first one", async (mode, digit) => {
    const env = setup();
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, ...Array.from({ length: Number(digit) - 1 }, () => "j"));
    await vi.waitFor(() => { expect(view.frame()).toContain(`> ${digit} New tmux ${mode}`); });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(`Opened in a new tmux ${mode}.`); });
    expect(env.tmuxCalls).toHaveBeenCalledOnce();
    expect(env.prepare).toHaveBeenCalledOnce();
  });

  it("ignores another key in the same tick while the open is running, then takes keys again", async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const env = setup({}, () => new Promise<boolean>((resolve) => { finish = resolve; }));
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opening..."); expect(env.tmuxCalls).toHaveBeenCalledOnce(); });
    expect(view.lines().at(-1)).toContain("ctrl+c quit");
    await press(view.stdin, "o", "q", "r");
    expect(view.frame()).not.toContain("Open in");
    expect(view.running()).toBe(true);
    finish(true);
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxCalls).toHaveBeenCalledOnce();
  });

  it.each([["window", "3"]] as const)("says the new %s could not be created when the tmux spawn fails, with nothing of the failure", async (mode, digit) => {
    for (const failure of [async () => false, async () => { throw new Error(`tmux ${CLAUDE} 0a1fa000-0000-4000-8000-000000000001 /work/alpha failed`); }]) {
      const env = setup({}, failure);
      const view = await draw([alpha()], env);
      await openMenu(view);
      await press(view.stdin, digit);
      await vi.waitFor(() => { expect(view.frame()).toContain(`Cannot open in tmux: the new ${mode} could not be created.`); });
      expectListBack(view);
      expect(view.status()).not.toMatch(/0a1fa000-0000-4000-8000-000000000001|\/work\/alpha|jarbas-test/);
      view.unmount();
    }
  });

  it("starts nothing when the user quits while the check is still running", async () => {
    let found: (detection: CliDetection) => void = () => undefined;
    const slow: SessionLister = { ...lister("claude-code", { cli: "not-found" }), detect: () => new Promise<CliDetection>((resolve) => { found = resolve; }) };
    const env = setup({ listers: [slow] });
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "3", "\u0003");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    found({ cli: "found", path: CLAUDE });
    await vi.waitFor(() => { expect(env.prepare).toHaveBeenCalledOnce(); });
    // The app awaits this same promise first, so its continuation (which would start the open) has run by now.
    await env.prepare.mock.results[0]?.value;
    expect(env.tmuxCalls).not.toHaveBeenCalled();
  });
});
