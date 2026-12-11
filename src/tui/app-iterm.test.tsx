import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { createPreparer } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { ITERM_TEXTS, createItermOpener, osascriptArgv } from "../launch/iterm.js";
import type { ItermAvailability, OsascriptSpawn } from "../launch/iterm.js";
import { encodePayload } from "../launch/native-payload.js";
import type { NativeRequest } from "../launch/native-payload.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ENTER, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, enterArea, entry, openMenu, press } from "../../test/tui-fixtures.js";
import { terminalsFor } from "../../test/terminal-fixtures.js";
import { App } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

afterEach(() => { cleanup(); });

const CLAUDE = "/opt/jarbas-test/bin/claude";
const CODEX = "/opt/jarbas-test/bin/codex";
const OPENCODE = "/opt/jarbas-test/bin/opencode";
const WORDS = ["/opt/jarbas-test/node/bin/node", "/opt/jarbas-test/repo/dist/bin/jarbas.js"];
const ITERM: ItermAvailability = { available: true };
const NO_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };

function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** The real preparer with fake detection and no file system access, a recording native spawn, and a fake osascript spawn. */
function setup(deps: Partial<LauncherDeps> = {}, osascript: OsascriptSpawn = async () => "ok", iterm: ItermAvailability = ITERM, words: readonly string[] | "unknown" = WORDS) {
  const nativeSpawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const osascriptCalls = vi.fn<OsascriptSpawn>(osascript);
  const launcher: LauncherDeps = {
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
    spawn: nativeSpawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...deps,
  };
  return { nativeSpawn, osascriptCalls, prepare: vi.fn(createPreparer(launcher)), openIterm: createItermOpener(iterm, words === "unknown" ? undefined : words, osascriptCalls, undefined), iterm };
}

async function draw(items: CatalogEntry[], env: ReturnType<typeof setup>) {
  const open = vi.fn(async () => "the native open ran");
  const openTmux = vi.fn(async () => "the test did not expect a tmux open");
  const props: TuiProps = {
    ...SAVED_SETUP, entries: items, notices: [], reload: async (): Promise<TuiData> => ({ entries: items, notices: [] }), open,
    prepare: env.prepare, terminals: terminalsFor({ available: false, reason: "not inside tmux" }, env.iterm, { tmux: openTmux, iterm: env.openIterm }), ...NO_PROBES, height: 24, width: 80, timeZone: "UTC", home: "/home/me", scope: GLOBAL_SCOPE,
  };
  const tree = <App {...props} />;
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  await enterArea({ stdin: view.stdin, frame, rerender: view.rerender }, tree);
  const lines = (): string[] => frame().split("\n");
  const status = (): string => lines().at(-2) ?? "";
  const running = (): boolean => view.stdin.listenerCount("readable") > 0;
  return { ...view, tree, open, openTmux, frame, lines, status, running };
}

const alpha = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title: "Alpha", nativeSessionId: "0a1fa000-0000-4000-8000-000000000001", projectPath: "/work/alpha", ...overrides });
const REQUEST: NativeRequest = { cwd: "/work/alpha", provider: "claude-code", id: "0a1fa000-0000-4000-8000-000000000001", cliPath: CLAUDE };
const textFor = (request: NativeRequest): string => `${WORDS.join(" ")} open-native ${encodePayload(request) ?? ""}`;

function expectListBack(view: Awaited<ReturnType<typeof draw>>): void {
  expect(view.frame()).toContain("╭─ Details");
  expect(view.frame()).not.toContain("Open in");
  expect(view.running()).toBe(true);
}

describe("App iTerm2 targets", () => {
  it("lists New iTerm2 tab and window after the tmux targets, shift+enter on the tab when tmux is not there", async () => {
    const view = await draw([alpha()], setup());
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      expect(view.frame()).toMatch(/│ {3}5 New iTerm2 tab +shift\+enter │/);
      expect(view.frame()).toMatch(/│ {3}6 New iTerm2 window +│/);
      expect(view.frame()).toContain("4 New tmux split (not inside tmux)");
    });
  });

  it.each<[string, string[], "tab" | "window"]>([
    ["New iTerm2 tab by digit", ["5"], "tab"],
    ["New iTerm2 window by digit", ["6"], "window"],
  ])("%s: gives osascript the exact array, closes the menu, keeps Jarbas open on the list with a fixed status", async (_name, keys, mode) => {
    const env = setup();
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, ...keys);
    await vi.waitFor(() => { expect(view.frame()).toContain(`Opened in a new iTerm2 ${mode}.`); });
    expect(env.osascriptCalls).toHaveBeenCalledExactlyOnceWith(osascriptArgv(mode, textFor(REQUEST)));
    expectListBack(view);
    expect(env.nativeSpawn).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    await openMenu(view, "╭─ Open in");
  });

  it("shows both targets dim with the reason outside iTerm2 and never starts anything for them", async () => {
    const env = setup({}, async () => "ok", NO_ITERM);
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "5", ENTER, "6", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("> 6 New iTerm2 window (not in iTerm2)"); });
    expect(view.frame()).toContain("5 New iTerm2 tab (not in iTerm2)");
    expect(view.frame()).toContain("╭─ Open in");
    expect(env.prepare).not.toHaveBeenCalled();
    expect(env.osascriptCalls).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: this session has an ID that Jarbas does not accept."],
  ])("refuses on the status line when %s, sends nothing to iTerm2, and stays on the list", async (_label, deps, fields, text) => {
    for (const digit of ["5", "6"]) {
      const env = setup(deps);
      const view = await draw([alpha(fields)], env);
      await openMenu(view);
      await press(view.stdin, digit);
      // The status line is cut at the width: compare the start.
      await vi.waitFor(() => { expect(view.frame()).toContain(text.slice(0, 70)); });
      expect(env.osascriptCalls).not.toHaveBeenCalled();
      expect(env.nativeSpawn).not.toHaveBeenCalled();
      expect(view.status()).not.toMatch(/-x|\/work\/alpha|0a1fa000-0000-4000-8000-000000000001|jarbas-test/);
      view.unmount();
    }
  });

  it("refuses with the install path text when Jarbas cannot write a safe command text", async () => {
    const env = setup({}, async () => "ok", ITERM, "unknown");
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "5");
    await vi.waitFor(() => { expect(view.status()).toContain("Cannot open in iTerm2: Jarbas's install path is not supported."); });
    expect(env.osascriptCalls).not.toHaveBeenCalled();
    expectListBack(view);
  });

  it.each<["tab" | "window", string, OsascriptSpawn, string]>([
    ["tab", "5", async () => "timeout", ITERM_TEXTS.permission],
    ["tab", "5", async () => "failed", "Cannot open in iTerm2: the new tab could not be created."],
    ["tab", "5", async () => { throw new Error(`execution error ${CLAUDE} 0a1fa000-0000-4000-8000-000000000001 /work/alpha (-1743)`); }, "Cannot open in iTerm2: the new tab could not be created."],
  ])("maps a %s open that ends badly to its fixed text, with nothing of the failure", async (_mode, digit, osascript, text) => {
    const env = setup({}, osascript);
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, digit);
    await vi.waitFor(() => { expect(view.frame()).toContain(text.slice(0, 60)); });
    expectListBack(view);
    expect(view.status()).not.toMatch(/0a1fa000-0000-4000-8000-000000000001|\/work\/alpha|jarbas-test|-1743/);
  });

  it.each([["tab", "5"]] as const)("opens the %s once when Enter arrives twice in the same tick, because the menu closes at the first one", async (mode, digit) => {
    const env = setup();
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, ...Array.from({ length: Number(digit) - 1 }, () => "j"));
    await vi.waitFor(() => { expect(view.frame()).toContain(`> ${digit} New iTerm2 ${mode}`); });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(`Opened in a new iTerm2 ${mode}.`); });
    expect(env.osascriptCalls).toHaveBeenCalledOnce();
    expect(env.prepare).toHaveBeenCalledOnce();
  });

  it("ignores other keys while osascript runs, then takes keys again", async () => {
    let finish: (outcome: "ok") => void = () => undefined;
    const env = setup({}, () => new Promise((resolve) => { finish = resolve; }));
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "5");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opening..."); expect(env.osascriptCalls).toHaveBeenCalledOnce(); });
    await press(view.stdin, "o", "q", "r");
    expect(view.frame()).not.toContain("Open in");
    expect(view.running()).toBe(true);
    finish("ok");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new iTerm2 tab."); });
    expect(env.osascriptCalls).toHaveBeenCalledOnce();
  });

  it("sends nothing when the user quits while the check is still running", async () => {
    let found: (detection: CliDetection) => void = () => undefined;
    const slow: SessionLister = { ...lister("claude-code", { cli: "not-found" }), detect: () => new Promise<CliDetection>((resolve) => { found = resolve; }) };
    const env = setup({ listers: [slow] });
    const view = await draw([alpha()], env);
    await openMenu(view);
    await press(view.stdin, "5", "\u0003");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    found({ cli: "found", path: CLAUDE });
    await vi.waitFor(() => { expect(env.prepare).toHaveBeenCalledOnce(); });
    // The app awaits this same promise first, so its continuation (which would start the open) has run by now.
    await env.prepare.mock.results[0]?.value;
    expect(env.osascriptCalls).not.toHaveBeenCalled();
  });
});
