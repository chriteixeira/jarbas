import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { createPreparer } from "../launch/open.js";
import type { LauncherDeps, OpenSession } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { createItermOpener, osascriptArgv } from "../launch/iterm.js";
import type { ItermAvailability, OsascriptSpawn } from "../launch/iterm.js";
import { encodePayload } from "../launch/native-payload.js";
import { createTmuxOpener, tmuxAvailability } from "../launch/tmux.js";
import type { TmuxAvailability, TmuxSpawn } from "../launch/tmux.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ALT_Q, ARROW_DOWN, BACKSPACE, CTRL_C, ENTER, ESCAPE, GLOBAL_SCOPE, KITTY, PAGE_DOWN, PAGE_UP, cleanupUntilExit, entry, press, renderUntilExit } from "../../test/tui-fixtures.js";
import { App, STATUS } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";
import { isTuiResult } from "./result.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const CLAUDE = "/opt/mirante-test/bin/claude";
const TMUX = "/opt/mirante-test/bin/tmux";
const WORDS = ["/opt/mirante-test/node/bin/node", "/opt/mirante-test/repo/dist/bin/mirante.js"];
const IN_TMUX: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });
const NO_TMUX: TmuxAvailability = { available: false, reason: "not inside tmux" };
const ITERM: ItermAvailability = { available: true };
const NO_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };

function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** Every way of opening wired with fakes: the real preparer, a recording open in place, fake tmux and osascript spawns. */
function setup(tmux: TmuxAvailability, iterm: ItermAvailability, deps: Partial<LauncherDeps> = {}) {
  const nativeSpawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const tmuxSpawn = vi.fn<TmuxSpawn>(async () => true);
  const osascriptSpawn = vi.fn<OsascriptSpawn>(async () => "ok");
  const launcher: LauncherDeps = {
    listers: [lister("claude-code", { cli: "found", path: CLAUDE })], spawn: nativeSpawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...deps,
  };
  const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
  const props: Omit<TuiProps, "entries"> = {
    notices: [], reload: async (): Promise<TuiData> => ({ entries: [], notices: [] }), open, prepare: vi.fn(createPreparer(launcher)),
    tmux, openTmux: createTmuxOpener(tmux, tmuxSpawn), iterm, openIterm: createItermOpener(iterm, WORDS, osascriptSpawn, undefined), inventory: async () => undefined,
    height: 24, width: 80, timeZone: "UTC", home: "/home/me", scope: GLOBAL_SCOPE,
  };
  return { props, open, nativeSpawn, tmuxSpawn, osascriptSpawn };
}

const items = (): CatalogEntry[] => [
  entry({ title: "Alpha", nativeSessionId: "alpha-id", projectPath: "/work/alpha" }),
  entry({ title: "Beta", nativeSessionId: "beta-id", projectPath: "/work/beta" }),
];

function draw(env: ReturnType<typeof setup>) {
  const view = render(<App entries={items()} {...env.props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  const selected = (): string => /^│ > .*$/m.exec(frame())?.[0] ?? "";
  return { ...view, frame, lines, selected, status: (): string => lines().at(-2) ?? "", running: (): boolean => view.stdin.listenerCount("readable") > 0 };
}

/** Nothing was opened or started. */
function expectNothingOpened(env: ReturnType<typeof setup>): void {
  expect(env.open).not.toHaveBeenCalled();
  expect(env.props.prepare).not.toHaveBeenCalled();
  expect(env.tmuxSpawn).not.toHaveBeenCalled();
  expect(env.osascriptSpawn).not.toHaveBeenCalled();
  expect(env.nativeSpawn).not.toHaveBeenCalled();
}

describe("Ctrl+Enter in the list", () => {
  it("does what Here, quit Mirante after does: leaves Ink with the checked command of the selected session", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = renderUntilExit(<App entries={items()} {...env.props} />);
    const done = view.waitUntilExit();
    await press(view.stdin, "j", KITTY.ctrlEnter);
    const result = await done;
    expect(isTuiResult(result)).toBe(true);
    expect(result).toEqual({ launch: { command: { command: CLAUDE, args: ["--resume", "beta-id"], cwd: "/work/beta" }, program: "claude" } });
    expect(env.open).not.toHaveBeenCalled();
    expect(env.nativeSpawn).not.toHaveBeenCalled();
  });

  it("refuses on the status line like the menu item, and Mirante stays open", async () => {
    const env = setup(NO_TMUX, NO_ITERM, { isDirectory: async () => false });
    const view = draw(env);
    await press(view.stdin, KITTY.ctrlEnter);
    await vi.waitFor(() => { expect(view.status()).toContain("Cannot open: the project directory no longer exists"); });
    expect(view.running()).toBe(true);
  });
});

describe("Shift+Enter in the list", () => {
  it("opens a tmux window inside tmux, even in iTerm2", async () => {
    const env = setup(IN_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, "j", KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.status()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxSpawn).toHaveBeenCalledExactlyOnceWith([TMUX, "new-window", "-n", "mirante", "-c", "/work/beta", "--", CLAUDE, "--resume", "beta-id"]);
    expect(env.osascriptSpawn).not.toHaveBeenCalled();
    expect(env.open).not.toHaveBeenCalled();
    expect(view.running()).toBe(true);
  });

  it("opens an iTerm2 tab outside tmux in iTerm2", async () => {
    const env = setup(NO_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.status()).toContain("Opened in a new iTerm2 tab."); });
    const payload = encodePayload({ cwd: "/work/alpha", provider: "claude-code", id: "alpha-id", cliPath: CLAUDE }) ?? "";
    expect(env.osascriptSpawn).toHaveBeenCalledExactlyOnceWith(osascriptArgv("tab", `${WORDS.join(" ")} open-native ${payload}`));
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
    expect(view.running()).toBe(true);
  });

  it("says no new-tab target is available, and opens nothing, outside tmux and iTerm2", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    await press(view.stdin, KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.status()).toBe(STATUS.noNewTab); });
    expect(STATUS.noNewTab).toBe("No new-tab target is available here.");
    expectNothingOpened(env);
    expect(view.running()).toBe(true);
  });

  it("opens once when it arrives twice in the same tick", async () => {
    const env = setup(IN_TMUX, NO_ITERM);
    const view = draw(env);
    view.stdin.write(KITTY.shiftEnter);
    view.stdin.write(KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.status()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxSpawn).toHaveBeenCalledOnce();
  });
});

describe("Enter keeps opening in place", () => {
  it.each([["a plain carriage return", ENTER], ["the kitty form of Enter", KITTY.enter]])("opens in place on %s, never through a shortcut", async (_name, key) => {
    const env = setup(IN_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, key);
    await vi.waitFor(() => { expect(env.open).toHaveBeenCalledOnce(); });
    expect(env.props.prepare).not.toHaveBeenCalled();
    expect(env.tmuxSpawn).not.toHaveBeenCalled();
    expect(env.osascriptSpawn).not.toHaveBeenCalled();
  });

  it.each([["Ctrl+Shift+Enter", KITTY.ctrlShiftEnter], ["Alt+Enter (kitty)", KITTY.altEnter], ["Alt+Enter (legacy)", "\u001B\r"]])("does nothing on %s", async (_name, key) => {
    const env = setup(IN_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, key, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Beta"); });
    expectNothingOpened(env);
  });
});

describe("the shortcuts outside the list", () => {
  it("are ignored while searching: nothing opens and the search stays open", async () => {
    const env = setup(IN_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, "/", "B", KITTY.ctrlEnter, KITTY.shiftEnter, "e");
    await vi.waitFor(() => { expect(view.status()).toBe("/Be_"); });
    expectNothingOpened(env);
  });

  it("are ignored in the menu: it stays open and nothing is confirmed", async () => {
    const env = setup(IN_TMUX, ITERM);
    const view = draw(env);
    await press(view.stdin, "o", KITTY.ctrlEnter, KITTY.shiftEnter, "j");
    await vi.waitFor(() => { expect(view.frame()).toMatch(/│ > 2 Here, quit Mirante after +ctrl\+enter │/); });
    expect(view.frame()).toContain("╭─ Open in");
    expectNothingOpened(env);
  });

  it("are ignored while an open is running", async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const env = setup(IN_TMUX, ITERM);
    env.tmuxSpawn.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const view = draw(env);
    await press(view.stdin, KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.status()).toBe(STATUS.opening); });
    await press(view.stdin, KITTY.shiftEnter, KITTY.ctrlEnter);
    finish(true);
    await vi.waitFor(() => { expect(view.status()).toContain("Opened in a new tmux window."); });
    expect(env.tmuxSpawn).toHaveBeenCalledOnce();
    expect(env.props.prepare).toHaveBeenCalledOnce();
    expect(view.running()).toBe(true);
  });
});

describe("today's keys with the kitty keyboard protocol on", () => {
  it("still moves with letters, arrows, and page keys, and quits on q", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Beta"); });
    await press(view.stdin, PAGE_UP);
    await vi.waitFor(() => { expect(view.selected()).toContain("Alpha"); });
    await press(view.stdin, PAGE_DOWN, "k", ARROW_DOWN);
    await vi.waitFor(() => { expect(view.selected()).toContain("Beta"); });
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
  });

  it("clears a kept search with the kitty Escape, and edits a search with Backspace", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    await press(view.stdin, "/", "B", "x", BACKSPACE);
    await vi.waitFor(() => { expect(view.status()).toBe("/B_"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("search: B"); });
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(view.frame()).not.toContain("search: B"); expect(view.frame()).toContain("Alpha"); });
  });

  it("clears the search being typed with the kitty Escape", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    await press(view.stdin, "/", "B", KITTY.escape);
    await vi.waitFor(() => { expect(view.frame()).toContain("Alpha"); expect(view.status()).not.toContain("/"); });
  });

  it("closes the menu with the kitty Escape and the legacy one alike", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    for (const escape of [KITTY.escape, ESCAPE]) {
      await press(view.stdin, "o");
      await vi.waitFor(() => { expect(view.frame()).toContain("╭─ Open in"); });
      await press(view.stdin, escape);
      await vi.waitFor(() => { expect(view.frame()).toContain("╭─ Details"); });
    }
    expectNothingOpened(env);
  });

  it("picks a menu item with a digit", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const view = draw(env);
    await press(view.stdin, "o", "1");
    await vi.waitFor(() => { expect(env.open).toHaveBeenCalledOnce(); });
  });

  it("ignores the kitty forms of Ctrl+R and Alt+q, like their legacy forms", async () => {
    const env = setup(NO_TMUX, NO_ITERM);
    const reload = vi.fn(env.props.reload);
    const view = render(<App entries={items()} {...env.props} reload={reload} />);
    await press(view.stdin, KITTY.ctrlR, KITTY.altQ, ALT_Q, "j");
    await vi.waitFor(() => { expect(/^│ > .*$/m.exec(view.lastFrame() ?? "")?.[0]).toContain("Beta"); });
    expect(reload).not.toHaveBeenCalled();
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
  });

  it.each([["the kitty form", KITTY.ctrlC], ["the legacy form", CTRL_C]])("quits on Ctrl+C in %s, from the list and from the menu", async (_name, ctrlC) => {
    for (const keys of [[ctrlC], ["o", ctrlC]]) {
      const env = setup(NO_TMUX, NO_ITERM);
      const view = draw(env);
      await press(view.stdin, ...keys);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
      view.unmount();
    }
  });
});
