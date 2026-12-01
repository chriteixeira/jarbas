import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { OPEN_TEXTS, createPreparer } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { ITERM_TEXTS, createItermOpener, osascriptArgv } from "../launch/iterm.js";
import type { ItermAvailability, OsascriptSpawn } from "../launch/iterm.js";
import { encodePayload } from "../launch/native-payload.js";
import type { NativeRequest } from "../launch/native-payload.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ENTER, GLOBAL_SCOPE, entry, press } from "../../test/tui-fixtures.js";
import { App } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

// The osascript spawn module is replaced for every test (test/setup.ts). In the last block its real code
// runs against a fake child process, so no osascript starts and no Apple Event is ever sent.
vi.mock("node:child_process", async (importOriginal) => ({ ...(await importOriginal<typeof import("node:child_process")>()), spawn: vi.fn() }));

afterEach(() => { vi.useRealTimers(); cleanup(); });

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const OPENCODE = "/opt/mirante-test/bin/opencode";
const WORDS = ["/opt/mirante-test/node/bin/node", "/opt/mirante-test/repo/dist/bin/mirante.js"];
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

function draw(items: CatalogEntry[], env: ReturnType<typeof setup>) {
  const open = vi.fn(async () => "the native open ran");
  const openTmux = vi.fn(async () => "the test did not expect a tmux open");
  const props: TuiProps = {
    entries: items, notices: [], reload: async (): Promise<TuiData> => ({ entries: items, notices: [] }), open,
    prepare: env.prepare, tmux: { available: false, reason: "not inside tmux" }, openTmux,
    iterm: env.iterm, openIterm: env.openIterm, inventory: async () => undefined, height: 24, width: 80, timeZone: "UTC", home: "/home/me", scope: GLOBAL_SCOPE,
  };
  const view = render(<App {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  const status = (): string => lines().at(-2) ?? "";
  const running = (): boolean => view.stdin.listenerCount("readable") > 0;
  return { ...view, open, openTmux, frame, lines, status, running };
}

const alpha = (overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title: "Alpha", nativeSessionId: "alpha-id", projectPath: "/work/alpha", ...overrides });
const REQUEST: NativeRequest = { cwd: "/work/alpha", provider: "claude-code", id: "alpha-id", cliPath: CLAUDE };
const textFor = (request: NativeRequest): string => `${WORDS.join(" ")} open-native ${encodePayload(request) ?? ""}`;

function expectListBack(view: ReturnType<typeof draw>): void {
  expect(view.frame()).toContain("╭─ Details");
  expect(view.frame()).not.toContain("Open in");
  expect(view.running()).toBe(true);
}

/** Waits for a check without vi.waitFor, which advances fake timers by itself. */
async function untilSettled(check: () => void): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    try { check(); return; } catch { await new Promise((resolve) => setImmediate(resolve)); }
  }
  check();
}

describe("App iTerm2 targets", () => {
  it("lists New iTerm2 tab and window after the tmux targets, shift+enter on the tab when tmux is not there", async () => {
    const view = draw([alpha()], setup());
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
    ["New iTerm2 tab by Enter", ["j", "j", "j", "j", ENTER], "tab"],
    ["New iTerm2 window by Enter", ["j", "j", "j", "j", "j", ENTER], "window"],
  ])("%s: gives osascript the exact array, closes the menu, keeps Mirante open on the list with a fixed status", async (_name, keys, mode) => {
    const env = setup();
    const view = draw([alpha()], env);
    await press(view.stdin, "o", ...keys);
    await vi.waitFor(() => { expect(view.frame()).toContain(`Opened in a new iTerm2 ${mode}.`); });
    expect(env.osascriptCalls).toHaveBeenCalledExactlyOnceWith(osascriptArgv(mode, textFor(REQUEST)));
    expectListBack(view);
    expect(env.nativeSpawn).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      view.stdin.write("o");
      expect(view.frame()).toContain("╭─ Open in");
    });
  });

  it("sends a Codex session with its provider, ID, folder, and CLI", async () => {
    const env = setup();
    const view = draw([entry({ title: "Shop", provider: "codex", nativeSessionId: "019a", projectPath: "/work/shop" })], env);
    await press(view.stdin, "o", "5");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new iTerm2 tab."); });
    expect(env.osascriptCalls).toHaveBeenCalledExactlyOnceWith(osascriptArgv("tab", textFor({ cwd: "/work/shop", provider: "codex", id: "019a", cliPath: CODEX })));
  });

  it.each([["tab", "5"], ["window", "6"]] as const)("sends an OpenCode session to a new iTerm2 %s with its provider, ID, folder, and CLI", async (mode, digit) => {
    const env = setup();
    const view = draw([entry({ title: "Shop", provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })], env);
    await press(view.stdin, "o", digit);
    await vi.waitFor(() => { expect(view.frame()).toContain(`Opened in a new iTerm2 ${mode}.`); });
    expect(env.osascriptCalls).toHaveBeenCalledExactlyOnceWith(osascriptArgv(mode, textFor({ cwd: "/work/shop", provider: "opencode", id: "ses_abc", cliPath: OPENCODE })));
  });

  it("carries an awkward folder only inside the hex payload", async () => {
    const env = setup();
    const projectPath = "/work/my \"app\" $HOME `id` ; café #{host}";
    const view = draw([alpha({ projectPath })], env);
    await press(view.stdin, "o", "6");
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new iTerm2 window."); });
    const argv = env.osascriptCalls.mock.calls[0]?.[0] ?? [];
    expect(argv.at(-1)).toMatch(/^[A-Za-z0-9/._-]+( [A-Za-z0-9/._-]+)*$/);
    expect(argv).toEqual(osascriptArgv("window", textFor({ ...REQUEST, cwd: projectPath })));
  });

  it("shows both targets dim with the reason outside iTerm2 and never starts anything for them", async () => {
    const env = setup({}, async () => "ok", NO_ITERM);
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "5", ENTER, "6", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("> 6 New iTerm2 window (not in iTerm2)"); });
    expect(view.frame()).toContain("5 New iTerm2 tab (not in iTerm2)");
    expect(view.frame()).toContain("╭─ Open in");
    expect(env.prepare).not.toHaveBeenCalled();
    expect(env.osascriptCalls).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the CLI is not found", { listers: [lister("claude-code", { cli: "not-found" })] }, {}, OPEN_TEXTS.notFound("claude")],
    ["the project directory is gone", { isDirectory: async () => false }, {}, OPEN_TEXTS.noDirectory],
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: the session ID is not valid."],
  ])("refuses on the status line when %s, sends nothing to iTerm2, and stays on the list", async (_label, deps, fields, text) => {
    for (const digit of ["5", "6"]) {
      const env = setup(deps);
      const view = draw([alpha(fields)], env);
      await press(view.stdin, "o", digit);
      // The status line is cut at the width: compare the start.
      await vi.waitFor(() => { expect(view.frame()).toContain(text.slice(0, 70)); });
      expect(env.osascriptCalls).not.toHaveBeenCalled();
      expect(env.nativeSpawn).not.toHaveBeenCalled();
      expect(view.status()).not.toMatch(/-x|\/work\/alpha|alpha-id|mirante-test/);
      view.unmount();
    }
  });

  it("refuses with the install path text when Mirante cannot write a safe command text", async () => {
    const env = setup({}, async () => "ok", ITERM, "unknown");
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "5");
    await vi.waitFor(() => { expect(view.status()).toContain("Cannot open in iTerm2: Mirante's install path is not supported."); });
    expect(env.osascriptCalls).not.toHaveBeenCalled();
    expectListBack(view);
  });

  it.each<["tab" | "window", string, OsascriptSpawn, string]>([
    ["tab", "5", async () => "timeout", ITERM_TEXTS.permission],
    ["window", "6", async () => "timeout", ITERM_TEXTS.permission],
    ["tab", "5", async () => "failed", "Cannot open in iTerm2: the new tab could not be created."],
    ["window", "6", async () => "failed", "Cannot open in iTerm2: the new window could not be created."],
    ["tab", "5", async () => { throw new Error(`execution error ${CLAUDE} alpha-id /work/alpha (-1743)`); }, "Cannot open in iTerm2: the new tab could not be created."],
  ])("maps a %s open that ends badly to its fixed text, with nothing of the failure", async (_mode, digit, osascript, text) => {
    const env = setup({}, osascript);
    const view = draw([alpha()], env);
    await press(view.stdin, "o", digit);
    await vi.waitFor(() => { expect(view.frame()).toContain(text.slice(0, 60)); });
    expectListBack(view);
    expect(view.status()).not.toMatch(/alpha-id|\/work\/alpha|mirante-test|-1743/);
  });

  it.each([["tab", "5"], ["window", "6"]] as const)("opens the %s once when Enter arrives twice in the same tick", async (mode, digit) => {
    const env = setup();
    const view = draw([alpha()], env);
    await press(view.stdin, "o", ...Array.from({ length: Number(digit) - 1 }, () => "j"));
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
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "5");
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
    const view = draw([alpha()], env);
    await press(view.stdin, "o", "5", "\u0003");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    found({ cli: "found", path: CLAUDE });
    await vi.waitFor(() => { expect(env.prepare).toHaveBeenCalledOnce(); });
    // The app awaits this same promise first, so its continuation (which would start the open) has run by now.
    await env.prepare.mock.results[0]?.value;
    expect(env.osascriptCalls).not.toHaveBeenCalled();
  });
});

/** The real `spawnOsascript` over a fake child: what an osascript that fails or hangs looks like in the app. */
describe("App iTerm2 targets with the real osascript spawn module", () => {
  class FakeChild extends EventEmitter {
    kill = vi.fn(() => true);
  }

  beforeEach(() => { vi.mocked(spawn).mockReset(); });

  async function withRealSpawn() {
    const { spawnOsascript } = await vi.importActual<typeof import("../launch/osascript-spawn.js")>("../launch/osascript-spawn.js");
    const child = new FakeChild();
    vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
    const env = setup({}, spawnOsascript);
    return { child, env, view: draw([alpha()], env) };
  }

  it("runs osascript with the argument array, ignored streams, and no shell, and reports success on exit code 0", async () => {
    const { child, view } = await withRealSpawn();
    await press(view.stdin, "o", "5");
    await vi.waitFor(() => { expect(spawn).toHaveBeenCalledOnce(); });
    expect(spawn).toHaveBeenCalledWith("/usr/bin/osascript", osascriptArgv("tab", textFor(REQUEST)).slice(1), { stdio: "ignore" });
    child.emit("exit", 0, null);
    await vi.waitFor(() => { expect(view.frame()).toContain("Opened in a new iTerm2 tab."); });
    expectListBack(view);
  });

  it("shows the fixed failure on a non-zero exit code, the way a refused permission or a stopped iTerm2 ends", async () => {
    const { child, view } = await withRealSpawn();
    await press(view.stdin, "o", "6");
    await vi.waitFor(() => { expect(spawn).toHaveBeenCalledOnce(); });
    child.emit("exit", 1, null);
    await vi.waitFor(() => { expect(view.frame()).toContain("Cannot open in iTerm2: the new window could not be created."); });
    expectListBack(view);
  });

  it("kills an osascript that does not answer in 10 seconds, not before, and shows the permission text", async () => {
    const { child, view } = await withRealSpawn();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view.stdin.write("o");
    await untilSettled(() => { expect(view.frame()).toContain("╭─ Open in"); });
    view.stdin.write("5");
    await untilSettled(() => { expect(spawn).toHaveBeenCalledOnce(); });
    await vi.advanceTimersByTimeAsync(9999);
    expect(child.kill).not.toHaveBeenCalled();
    expect(view.frame()).toContain("Opening...");
    await vi.advanceTimersByTimeAsync(1);
    await untilSettled(() => { expect(view.frame()).toContain("Cannot open in iTerm2: allow Automation for iTerm2 in Privacy & Security."); });
    expect(child.kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
    expectListBack(view);
  });
});
