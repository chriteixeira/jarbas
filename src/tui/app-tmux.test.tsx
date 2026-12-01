import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { OPEN_TEXTS, createPreparer } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { createTmuxOpener, tmuxAvailability } from "../launch/tmux.js";
import type { TmuxAvailability, TmuxSpawn } from "../launch/tmux.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ENTER, GLOBAL_SCOPE, cleanupUntilExit, entry, press } from "../../test/tui-fixtures.js";
import { App } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

// The tmux spawn module is replaced for every test (test/setup.ts). Here its real code runs against a
// fake child process, so a tmux that fails, errors, or hangs is seen through the whole app.
vi.mock("node:child_process", async (importOriginal) => ({ ...(await importOriginal<typeof import("node:child_process")>()), spawn: vi.fn() }));

afterEach(() => { vi.useRealTimers(); cleanup(); cleanupUntilExit(); });

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const OPENCODE = "/opt/mirante-test/bin/opencode";
const TMUX = "/opt/mirante-test/bin/tmux";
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

function draw(items: CatalogEntry[], env: ReturnType<typeof setup>) {
  const open = vi.fn(async () => "the native open ran");
  const props: TuiProps = {
    entries: items, notices: [], reload: async (): Promise<TuiData> => ({ entries: items, notices: [] }), open,
    prepare: env.prepare, tmux: env.tmux, openTmux: env.openTmux, iterm: { available: false, reason: "not in iTerm2" }, openIterm: async () => "the test did not expect an iTerm2 open", inventory: async () => undefined, height: 24, width: 80, timeZone: "UTC", home: "/home/me", scope: GLOBAL_SCOPE,
  };
  const view = render(<App {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  /** The status line: the one above the key hints. */
  const status = (): string => lines().at(-2) ?? "";
  const running = (): boolean => view.stdin.listenerCount("readable") > 0;
  return { ...view, open, frame, lines, status, running };
}

const alpha = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title: "Alpha", nativeSessionId: "alpha-id", projectPath: "/work/alpha", ...overrides });
const WINDOW = [TMUX, "new-window", "-n", "mirante", "-c", "/work/alpha", "--", CLAUDE, "--resume", "alpha-id"];
const SPLIT = [TMUX, "split-window", "-h", "-t", "%7", "-c", "/work/alpha", "--", CLAUDE, "--resume", "alpha-id"];

/**
 * Waits for a check without vi.waitFor, which advances fake timers by itself. Used only in the test that
 * fakes the timeout timer, where advancing time more than the test says would hide the 3 second rule.
 */
async function untilSettled(check: () => void): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    try { check(); return; } catch { await new Promise((resolve) => setImmediate(resolve)); }
  }
  check();
}

/** The menu is closed, the list is back with its Details box, and Mirante still takes keys. */
function expectListBack(view: ReturnType<typeof draw>): void {
  expect(view.frame()).toContain("╭─ Details");
  expect(view.frame()).not.toContain("Open in");
  expect(view.running()).toBe(true);
}

describe("App tmux targets", () => {
  it.each<[string, string[], string[], string]>([
    ["New tmux window", ["j", "j", ENTER], WINDOW, "Opened in a new tmux window."],
    ["New tmux split", ["j", "j", "j", ENTER], SPLIT, "Opened in a new tmux split."],
    ["New tmux window by digit", ["3"], WINDOW, "Opened in a new tmux window."],
    ["New tmux split by digit", ["4"], SPLIT, "Opened in a new tmux split."],
  ])("%s: gives tmux the exact array, closes the menu, keeps Mirante open on the list with a fixed status", async (_name, keys, argv, text) => {
    const env = setup();
    const view = draw([alpha()], env);
    await press(view.stdin, "o", ...keys);
    await vi.waitFor(() => { expect(view.frame()).toContain(text); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith(argv);
    expectListBack(view);
    expect(view.lines().at(-1)).toContain("enter open · o open in");
    expect(env.nativeSpawn).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    // The list takes keys again.
    await vi.waitFor(() => {
      view.stdin.write("o");
      expect(view.frame()).toContain("╭─ Open in");
    });
  });

  it("starts a Codex session as codex resume <id> in its folder", async () => {
    const env = setup();
    const view = draw([entry({ title: "Shop", provider: "codex", nativeSessionId: "019a", projectPath: "/work/shop" })], env);
    await press(view.stdin, "o", "3");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith([TMUX, "new-window", "-n", "mirante", "-c", "/work/shop", "--", CODEX, "resume", "019a"]);
  });

  it("starts an OpenCode session as opencode --session <id> --standalone in its folder, in a new tmux window", async () => {
    const env = setup();
    const view = draw([entry({ title: "Shop", provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })], env);
    await press(view.stdin, "o", "3");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith([TMUX, "new-window", "-n", "mirante", "-c", "/work/shop", "--", OPENCODE, "--session", "ses_abc", "--standalone"]);
  });

  it("starts an OpenCode session as opencode --session <id> --standalone in its folder, in a new tmux split", async () => {
    const env = setup();
    const view = draw([entry({ title: "Shop", provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })], env);
    await press(view.stdin, "o", "4");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux split."); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith([TMUX, "split-window", "-h", "-t", "%7", "-c", "/work/shop", "--", OPENCODE, "--session", "ses_abc", "--standalone"]);
  });

  it("escapes the folder and the program arguments in what it gives tmux", async () => {
    const env = setup();
    const view = draw([alpha({ projectPath: "/work/my \"app\" #{host} $HOME\\ café;", nativeSessionId: "id;" })], env);
    await press(view.stdin, "o", "4");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux split."); });
    expect(env.tmuxCalls).toHaveBeenCalledExactlyOnceWith([
      TMUX, "split-window", "-h", "-t", "%7", "-c", "/work/my \"app\" ##{host} $HOME\\ café\\;", "--", CLAUDE, "--resume", "id\\;",
    ]);
  });

  it("shows the target dim with its reason outside tmux and never starts anything for it", async () => {
    const env = setup({}, async () => true, OUTSIDE);
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "3", ENTER, "4", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("> 4 New tmux split (not inside tmux)"); });
    expect(view.frame()).toContain("╭─ Open in");
    expect(env.prepare).not.toHaveBeenCalled();
    expect(env.tmuxCalls).not.toHaveBeenCalled();
    expect(env.nativeSpawn).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the CLI is not found", { listers: [lister("claude-code", { cli: "not-found" })] }, {}, OPEN_TEXTS.notFound("claude")],
    ["the project directory is gone", { isDirectory: async () => false }, {}, OPEN_TEXTS.noDirectory],
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: the session ID is not valid."],
  ])("refuses on the status line when %s, starts no tmux, and stays on the list", async (_label, deps, fields, text) => {
    for (const digit of ["3", "4"]) {
      const env = setup(deps);
      const view = draw([alpha(fields)], env);
      await press(view.stdin, "o", digit);
      await vi.waitFor(() => { expect(view.frame()).toContain(text); });
      expect(env.tmuxCalls).not.toHaveBeenCalled();
      expect(env.nativeSpawn).not.toHaveBeenCalled();
      expectListBack(view);
      expect(view.status()).not.toMatch(/-x|\/work\/alpha|alpha-id|mirante-test/);
      view.unmount();
    }
  });

  it.each([["window", "3"], ["split", "4"]] as const)("opens the %s once when Enter arrives twice in the same tick", async (mode, digit) => {
    const env = setup();
    const view = draw([alpha()], env);
    await press(view.stdin, "o", ...Array.from({ length: Number(digit) - 1 }, () => "j"));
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
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "3");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opening..."); expect(env.tmuxCalls).toHaveBeenCalledOnce(); });
    expect(view.lines().at(-1)).toContain("ctrl+c quit");
    await press(view.stdin, "o", "q", "r");
    expect(view.frame()).not.toContain("Open in");
    expect(view.running()).toBe(true);
    finish(true);
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxCalls).toHaveBeenCalledOnce();
  });

  it.each([["window", "3"], ["split", "4"]] as const)("says the new %s could not be created when the tmux spawn fails, with nothing of the failure", async (mode, digit) => {
    for (const failure of [async () => false, async () => { throw new Error(`tmux ${CLAUDE} alpha-id /work/alpha failed`); }]) {
      const env = setup({}, failure);
      const view = draw([alpha()], env);
      await press(view.stdin, "o", digit);
      await vi.waitFor(() => { expect(view.frame()).toContain(`Cannot open in tmux: the new ${mode} could not be created.`); });
      expectListBack(view);
      expect(view.status()).not.toMatch(/alpha-id|\/work\/alpha|mirante-test/);
      view.unmount();
    }
  });

  it("starts nothing when the user quits while the check is still running", async () => {
    let found: (detection: CliDetection) => void = () => undefined;
    const slow: SessionLister = { ...lister("claude-code", { cli: "not-found" }), detect: () => new Promise<CliDetection>((resolve) => { found = resolve; }) };
    const env = setup({ listers: [slow] });
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "3", "\u0003");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    found({ cli: "found", path: CLAUDE });
    await vi.waitFor(() => { expect(env.prepare).toHaveBeenCalledOnce(); });
    // The app awaits this same promise first, so its continuation (which would start the open) has run by now.
    await env.prepare.mock.results[0]?.value;
    expect(env.tmuxCalls).not.toHaveBeenCalled();
  });
});

/** The real `spawnTmux` over a fake child: what a tmux that exits badly, cannot start, or hangs looks like in the app. */
describe("App tmux targets with the real tmux spawn module", () => {
  class FakeChild extends EventEmitter {
    kill = vi.fn(() => true);
  }

  beforeEach(() => { vi.mocked(spawn).mockReset(); });

  async function withRealSpawn() {
    const { spawnTmux } = await vi.importActual<typeof import("../launch/tmux-spawn.js")>("../launch/tmux-spawn.js");
    const child = new FakeChild();
    vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
    const env = setup({}, spawnTmux);
    return { child, env, view: draw([alpha()], env) };
  }

  it("runs tmux with the argument array, ignored streams, and no shell, and reports success on exit code 0", async () => {
    const { child, view } = await withRealSpawn();
    await press(view.stdin, "o", "3");
    await vi.waitFor(() => { expect(spawn).toHaveBeenCalledOnce(); });
    expect(spawn).toHaveBeenCalledWith(TMUX, WINDOW.slice(1), { stdio: "ignore" });
    child.emit("exit", 0, null);
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new tmux window."); });
    expectListBack(view);
  });

  it("shows the fixed failure on a non-zero exit code", async () => {
    const { child, view } = await withRealSpawn();
    await press(view.stdin, "o", "4");
    await vi.waitFor(() => { expect(spawn).toHaveBeenCalledOnce(); });
    child.emit("exit", 1, null);
    await vi.waitFor(() => { expect(view.frame()).toContain("Cannot open in tmux: the new split could not be created."); });
    expectListBack(view);
  });

  it("shows the fixed failure when tmux cannot be started, without the error text", async () => {
    const { child, view } = await withRealSpawn();
    await press(view.stdin, "o", "3");
    await vi.waitFor(() => { expect(spawn).toHaveBeenCalledOnce(); });
    child.emit("error", new Error(`spawn ${TMUX} ENOENT`));
    await vi.waitFor(() => { expect(view.frame()).toContain("Cannot open in tmux: the new window could not be created."); });
    expect(view.frame()).not.toContain("ENOENT");
    expectListBack(view);
  });

  it("kills a tmux that does not answer in 3 seconds, not before, and shows the fixed failure", async () => {
    const { child, view } = await withRealSpawn();
    // Only the timeout timer is faked; keys are written directly because the key helper waits on real timers.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view.stdin.write("o");
    await untilSettled(() => { expect(view.frame()).toContain("╭─ Open in"); });
    view.stdin.write("3");
    await untilSettled(() => { expect(spawn).toHaveBeenCalledOnce(); });
    await vi.advanceTimersByTimeAsync(2999);
    expect(child.kill).not.toHaveBeenCalled();
    expect(view.frame()).toContain("Opening...");
    await vi.advanceTimersByTimeAsync(1);
    await untilSettled(() => { expect(view.frame()).toContain("Cannot open in tmux: the new window could not be created."); });
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expectListBack(view);
  });
});
