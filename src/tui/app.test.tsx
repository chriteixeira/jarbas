import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { OPEN_TEXTS, createOpener, createPreparer, runGuarded } from "../launch/open.js";
import type { LauncherDeps, OpenSession, PrepareOpen } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { tmuxAvailability } from "../launch/tmux.js";
import type { OpenInTmux, TmuxAvailability } from "../launch/tmux.js";
import type { ItermAvailability, OpenInIterm } from "../launch/iterm.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { ARROW_DOWN, ARROW_UP, CTRL_C, ENTER, ESCAPE, GLOBAL_SCOPE, cleanupUntilExit, entry, press, pressUntil, renderUntilExit, tick } from "../../test/tui-fixtures.js";
import { App, STATUS } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";
import { isTuiResult } from "./result.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const OPENCODE = "/opt/mirante-test/bin/opencode";
const TMUX = "/opt/mirante-test/bin/tmux";
const OUTSIDE: TmuxAvailability = { available: false, reason: "not inside tmux" };
const NOT_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };
const INSIDE: TmuxAvailability = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: TMUX });

function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** The real opener and preparer with a fake spawn, fake detection, and no file system or signal side effects. */
function opener(overrides: Partial<LauncherDeps> = {}) {
  const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const deps: LauncherDeps = {
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
    spawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...overrides,
  };
  return { spawn, deps, open: createOpener(deps), prepare: createPreparer(deps) };
}

function draw(props: Partial<TuiProps> = {}) {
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

describe("App", () => {
  it("shows one row per session with the first one selected", () => {
    const { frame } = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })] });
    expect(frame()).toContain("1/2 ─╮");
    expect(frame()).toContain("> 17/11/26 10:00  Claude    Alpha");
    expect(frame()).toContain("  17/11/26 10:00  Claude    Beta");
  });

  it("says so when there are no sessions", () => {
    expect(draw().frame()).toContain("No sessions.");
  });

  it("shows the sync notices on the status line", () => {
    expect(draw({ notices: ["Discovery is off until you consent."] }).frame()).toContain("Discovery is off until you consent.");
  });

  it("uses the full height", () => {
    expect(draw({ height: 10 }).frame().split("\n")).toHaveLength(10);
  });

  it("quits on Ctrl+C in the list", async () => {
    const view = draw({ entries: [entry({ title: "Alpha" })] });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
  });

  it("quits on Ctrl+C, also while searching", async () => {
    const view = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })] });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, "/", CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
    const after = view.frame();
    await press(view.stdin, "x", "j");
    expect(view.frame()).toBe(after);
  });

  it("quits on q", async () => {
    const view = draw({ entries: [entry({ title: "Alpha" })] });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, "q");
    await vi.waitFor(() => {
      expect(view.stdin.listenerCount("readable")).toBe(0);
    });
  });
});

describe("App scope", () => {
  const FOLDER = "/home/me/project/mirante";
  const here = entry({ title: "Here", projectPath: FOLDER });
  const elsewhere = entry({ title: "Elsewhere", projectPath: "/work/api" });
  const title = (view: { frame: () => string }): string => view.frame().split("\n")[0] ?? "";

  it("starts on the scope folder when it has sessions, without a status text", () => {
    const view = draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/1 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).not.toContain("Elsewhere");
  });

  it("starts on the whole machine, and says so once on the status line, when the default scope has nothing", async () => {
    const view = draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/1 ─╮$/);
    expect(view.frame()).toContain(STATUS.noneHere);
    expect(view.frame()).toContain("Elsewhere");
    // Once: the next status replaces it, and the view stays where it is.
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(title(view)).toContain("Sessions · all");
  });

  it("shows the fixed text before the sync notices", () => {
    const view = draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, notices: ["Discovery is off until you consent."] });
    expect(view.frame()).toContain(`${STATUS.noneHere}  Discovery is off until you consent.`.slice(0, 78));
  });

  it("does not claim sessions are shown when the catalog has none, and keeps the sync notice whole", () => {
    const view = draw({ entries: [], scope: { folder: FOLDER, mode: "here" }, notices: ["Discovery is off until you consent."] });
    expect(title(view)).toContain("Sessions · all");
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("Discovery is off until you consent.");
  });

  it("treats a folder with only missing sessions as empty", () => {
    const view = draw({ entries: [entry({ title: "Gone", projectPath: FOLDER, missing: true }), elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(view.frame()).toContain(STATUS.noneHere);
  });

  it("counts a folder with only archived sessions as having sessions", () => {
    const view = draw({ entries: [entry({ title: "Old", projectPath: FOLDER, archived: true }), elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("No sessions to show. Press a to show archived ones.");
  });

  it("stays scoped for --path even when the folder has nothing, without the text", () => {
    const view = draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "path" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 0\/0 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("No sessions in this folder. Press s to show all.");
  });

  it("starts on the whole machine for --global, without the text, and s goes to the folder", async () => {
    const view = draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "global" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/2 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/1 ─╮$/); });
  });

  it("keeps the view when a reload brings sessions to a folder that had none", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [here, elsewhere], notices: [] }));
    const view = draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, reload, height: 10 });
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/2 ─╮$/);
  });

  it("keeps the whole catalog behind the scope: a reload shows new sessions of both views", async () => {
    const later = entry({ title: "Later", projectPath: `${FOLDER}/sub` });
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [here, elsewhere, later], notices: [] }));
    const view = draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "here" }, reload, height: 10 });
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(title(view)).toMatch(/1\/2 ─╮$/); });
    expect(view.frame()).toContain("Later");
    expect(view.frame()).not.toContain("Elsewhere");
  });
});

describe("App open", () => {
  it("opens the selected Claude Code session with claude --resume <id> in its project directory", async () => {
    const { spawn, open } = opener();
    const items = [entry({ title: "Alpha" }), entry({ title: "Beta", nativeSessionId: "beta-id", projectPath: "/work/beta" })];
    const view = draw({ entries: items, open });
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "beta-id"], cwd: "/work/beta" });
      expect(view.frame()).toContain("claude exited with code 0.");
    });
  });

  it("opens a Codex session with codex resume <id>", async () => {
    const { spawn, open } = opener();
    const view = draw({ entries: [entry({ provider: "codex", nativeSessionId: "019a", projectPath: "/work/shop" })], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CODEX, args: ["resume", "019a"], cwd: "/work/shop" });
    });
  });

  it("opens an OpenCode session with opencode --session <id> --standalone", async () => {
    const { spawn, open } = opener();
    const view = draw({ entries: [entry({ provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: OPENCODE, args: ["--session", "ses_abc", "--standalone"], cwd: "/work/shop" });
    });
  });

  it("shows the signal that ended the child", async () => {
    const { open } = opener({ spawn: () => ({ status: null, signal: "SIGTERM", failed: false }) });
    const view = draw({ entries: [entry()], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("claude ended by signal SIGTERM.");
    });
  });

  it("returns to the list with the selection and the search kept", async () => {
    const { spawn, open } = opener();
    const items = [entry({ title: "Fix login" }), entry({ title: "Write docs" }), entry({ title: "Login page" })];
    const view = draw({ entries: items, open });
    await press(view.stdin, "/", "l", "o", "g", ENTER, "j", ENTER);
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledOnce();
      // The screen takes keys again only after the status line shows the result of the open.
      expect(view.frame()).toContain("claude exited with code 0.");
      expect(view.frame()).toContain("search: log");
      expect(view.selected()).toContain("Login page");
    });
    // Ink listens for keys again one effect after the screen shows the result, so a first k may land
    // before that. k on the first row changes nothing more, so it is repeated until it takes.
    await vi.waitFor(() => {
      view.stdin.write("k");
      expect(view.selected()).toContain("Fix login");
    });
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the CLI is not found", { listers: [lister("claude-code", { cli: "not-found" })] }, {}, OPEN_TEXTS.notFound("claude")],
    ["the project directory is gone", { isDirectory: async () => false }, {}, OPEN_TEXTS.noDirectory],
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: the session ID is not valid."],
  ])("refuses on the status line when %s, and starts nothing", async (_label, deps, fields, text) => {
    const { spawn, open } = opener(deps);
    const view = draw({ entries: [entry({ title: "Alpha", ...fields })], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(spawn).not.toHaveBeenCalled();
      expect(view.frame()).toContain(text);
      expect(view.selected()).toContain("Alpha");
    });
  });

  it("starts nothing when the user quits while the open is still checking", async () => {
    let found: (detection: CliDetection) => void = () => undefined;
    const slow: SessionLister = { ...lister("claude-code", { cli: "not-found" }), detect: () => new Promise<CliDetection>((resolve) => { found = resolve; }) };
    const real = opener({ listers: [slow] });
    const open = vi.fn(real.open);
    const view = draw({ entries: [entry()], open });
    await press(view.stdin, ENTER, CTRL_C);
    found({ cli: "found", path: CLAUDE });
    await expect(open.mock.results[0]?.value).resolves.toBe(OPEN_TEXTS.handoffFailed);
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("opens once when Enter arrives twice in the same tick", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = draw({ entries: [entry({ title: "Alpha" })], open });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(real.spawn).toHaveBeenCalledOnce();
  });

  it("runs only the open when r follows Enter in the same tick", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = draw({ entries: [entry({ title: "Alpha" })], open });
    view.stdin.write(ENTER);
    view.stdin.write("r");
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("runs only the sync when Enter follows r in the same tick", async () => {
    const view = draw({ entries: [entry({ title: "Alpha" })] });
    view.stdin.write("r");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(view.reload).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("ignores list keys while opening", async () => {
    let finish: (line: string) => void = () => undefined;
    const open = vi.fn<OpenSession>(() => new Promise<string>((resolve) => { finish = resolve; }));
    const view = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain(STATUS.opening);
    });
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => {
      expect(open).toHaveBeenCalledOnce();
    });
    finish("claude exited with code 0.");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Alpha");
      expect(view.frame()).toContain("claude exited with code 0.");
    });
  });
});

describe("App sync again", () => {
  it("does not let the list's own keys or q act when they arrive in the same tick as r", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const items = [entry({ title: "Alpha" }), entry({ title: "Beta" })];
    const view = draw({ entries: items, reload });
    // One ordered write: the list has not drawn the busy state yet when `a`, `j`, `/`, and `q` come.
    for (const key of ["r", "a", "j", "/", "q"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.syncing); });
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    // The list is as it was: first row selected, no archived toggle, no search, and Mirante is still running (a quit would have waited for the reload).
    expect(view.selected()).toContain("Alpha");
    expect(view.frame().split("\n")[0]).not.toContain("archived shown");
    expect(view.frame()).not.toContain("/_");
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).toContain("Beta"); }); // The list takes keys again, so it is still running.
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
  });

  it("syncs again on r and shows the reloaded list", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [entry({ title: "Fresh" })], notices: [] }));
    const view = draw({ entries: [entry({ title: "Stale" })], reload });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledOnce();
      expect(view.frame()).toContain("Fresh");
      expect(view.frame()).not.toContain("Stale");
      expect(view.frame()).toContain(STATUS.synced);
    });
  });

  it("shows the notices of the new sync", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [], notices: ["sync skipped, codex listing timed out"] }));
    const view = draw({ reload });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("sync skipped, codex listing timed out");
    });
  });

  it("keeps the selected session selected after the reload moves it", async () => {
    const [a, b, c] = [entry({ title: "A" }), entry({ title: "B" }), entry({ title: "C" })] as [CatalogEntry, CatalogEntry, CatalogEntry];
    const moved = { ...b, native: { updatedAt: "2026-11-25T10:00:00.000Z" } };
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [a, moved, c], notices: [] }));
    const view = draw({ entries: [a, b, c], reload });
    await press(view.stdin, "j", "r");
    await vi.waitFor(() => {
      expect(view.frame().split("\n")[3]).toContain("B");
      expect(view.selected()).toContain("B");
    });
  });

  it("shows a fixed text when the reload fails, and keeps the old list", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => { throw new Error("Catalog /secret/path is invalid"); });
    const view = draw({ entries: [entry({ title: "Kept" })], reload });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.frame()).toContain(STATUS.reloadFailed);
      expect(view.frame()).not.toContain("/secret/path");
      expect(view.frame()).toContain("Kept");
    });
  });

  it("ignores keys while syncing", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const items = [entry({ title: "A" }), entry({ title: "B" })];
    const view = draw({ entries: items, reload });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.frame()).toContain(STATUS.syncing);
    });
    await press(view.stdin, "r", "j");
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledOnce();
    });
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => {
      expect(view.frame()).toContain(STATUS.synced);
      expect(view.selected()).toContain("A");
    });
  });
});

const MENU_HINTS = " enter open · 1-9 pick · esc close · ↑↓ jk move";

/** The selected line of the "Open in" menu, such as `> 1 Here, return to Mirante after`, or "". */
const menuSelected = (frame: string): string => /^│ (> [1-9] .*?)(?: {2,}(?:ctrl|shift)\+enter)? *│$/m.exec(frame)?.[1] ?? "";

function drawMenu(props: Partial<TuiProps> = {}) {
  return draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })], height: 24, width: 80, ...props });
}

describe("App Open in menu", () => {
  it("opens on o in place of the Details box, with the six targets, the first selected, and the menu's keys in the hints", async () => {
    const view = drawMenu();
    expect(view.frame()).toContain("╭─ Details");
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("╭─ Open in ");
      expect(view.frame()).not.toContain("Details");
      expect(menuSelected(view.frame())).toBe("> 1 Here, return to Mirante after");
      expect(view.frame()).toContain("  2 Here, quit Mirante after");
      expect(view.frame()).toContain("  3 New tmux window (not inside tmux)");
      expect(view.frame()).toContain("  4 New tmux split (not inside tmux)");
      expect(view.frame()).toContain("  5 New iTerm2 tab (not in iTerm2)");
      expect(view.frame()).toContain("  6 New iTerm2 window (not in iTerm2)");
      expect(view.frame().split("\n").at(-1)).toBe(MENU_HINTS);
    });
  });

  /** One framed menu line at width 80: 76 columns inside, the shortcut (if any) dim at the right end. */
  const menuLine = (selected: boolean, text: string, shortcut = ""): string => `│ ${selected ? ">" : " "} ${text}${" ".repeat(76 - 2 - text.length - shortcut.length)}${shortcut} │`;

  it("draws the menu at 80x24 outside tmux and iTerm2 as a titled rounded box, the tmux and iTerm2 targets with their reason, ctrl+enter on its row", async () => {
    const view = drawMenu();
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(24);
      const at = lines.findIndex((line) => line.startsWith("╭─ Open in"));
      expect(lines.slice(at, at + 8)).toEqual([
        `╭─ Open in ${"─".repeat(68)}╮`,
        menuLine(true, "1 Here, return to Mirante after"),
        menuLine(false, "2 Here, quit Mirante after", "ctrl+enter"),
        menuLine(false, "3 New tmux window (not inside tmux)"),
        menuLine(false, "4 New tmux split (not inside tmux)"),
        menuLine(false, "5 New iTerm2 tab (not in iTerm2)"),
        menuLine(false, "6 New iTerm2 window (not in iTerm2)"),
        `╰${"─".repeat(78)}╯`,
      ]);
      expect(lines.slice(at + 8)).toEqual(["", MENU_HINTS]);
    });
  });

  it("draws the menu at 80x24 inside tmux with the tmux targets available and shift+enter on the tmux window", async () => {
    const view = drawMenu({ tmux: INSIDE });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(24);
      const at = lines.findIndex((line) => line.startsWith("╭─ Open in"));
      expect(lines.slice(at, at + 8)).toEqual([
        `╭─ Open in ${"─".repeat(68)}╮`,
        menuLine(true, "1 Here, return to Mirante after"),
        menuLine(false, "2 Here, quit Mirante after", "ctrl+enter"),
        menuLine(false, "3 New tmux window", "shift+enter"),
        menuLine(false, "4 New tmux split"),
        menuLine(false, "5 New iTerm2 tab (not in iTerm2)"),
        menuLine(false, "6 New iTerm2 window (not in iTerm2)"),
        `╰${"─".repeat(78)}╯`,
      ]);
      expect(lines.slice(at + 8)).toEqual(["", MENU_HINTS]);
    });
  });

  it("shows tmux not found as the reason when tmux is missing", async () => {
    const view = drawMenu({ tmux: { available: false, reason: "tmux not found" } });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("3 New tmux window (tmux not found)");
      expect(view.frame()).toContain("4 New tmux split (tmux not found)");
    });
  });

  it("does nothing on o when there is no session", async () => {
    const view = draw({ entries: [], height: 24 });
    await press(view.stdin, "o", "j");
    await vi.waitFor(() => { expect(view.frame()).toContain("Details"); });
    expect(view.frame()).not.toContain("Open in");
  });

  it("moves with the arrows and with j and k, and stays inside the list", async () => {
    const view = drawMenu({ tmux: INSIDE });
    await press(view.stdin, "o", ARROW_DOWN);
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 2 Here, quit Mirante after"); });
    await press(view.stdin, "j", "j", "j", "j", "j");
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 6 New iTerm2 window (not in iTerm2)"); });
    await press(view.stdin, ARROW_UP);
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 5 New iTerm2 tab (not in iTerm2)"); });
    await press(view.stdin, "k", "k", "k", "k", "k");
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 1 Here, return to Mirante after"); });
  });

  it("turns the list's keys off while open: j, /, r, g, and a change nothing in the list", async () => {
    const view = drawMenu();
    await press(view.stdin, "o", "/", "r", "a", "G");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.selected()).toContain("Alpha");
    expect(view.frame().split("\n").at(-2)).not.toContain("_");
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it.each([
    ["Escape", ESCAPE],
    ["o", "o"],
    ["q", "q"],
  ])("closes on %s without opening anything or quitting Mirante", async (_name, key) => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = drawMenu({ open, prepare: real.prepare });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    await press(view.stdin, key);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("╭─ Details");
      expect(view.frame()).not.toContain("Open in");
      expect(view.frame().split("\n").at(-1)).toContain("enter open · o open in");
    });
    // Still running: the list takes keys again.
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await vi.waitFor(() => {
      view.stdin.write("j");
      expect(view.selected()).toContain("Beta");
    });
    expect(open).not.toHaveBeenCalled();
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("quits on Ctrl+C from the menu", async () => {
    const view = drawMenu();
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
  });

  it("ignores o and q arriving in the same tick: the menu opens and Mirante is still running", async () => {
    const view = drawMenu();
    view.stdin.write("o");
    view.stdin.write("q");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    await tick(100);
    expect(view.frame()).toContain("Open in");
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
  });

  it("does not let the list's own keys act when they arrive in the same tick as o", async () => {
    const view = drawMenu();
    // One ordered write: the list has not drawn the menu yet when `a`, `j`, `s`, and `/` come.
    for (const key of ["o", "a", "j", "s", "/"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    // Escape closes the menu, and is the marker that the keys before it were handled. It is harmless to repeat.
    await pressUntil(view.stdin, ESCAPE, () => { expect(view.frame()).not.toContain("Open in"); });
    expect(view.frame().split("\n")[0]).not.toContain("archived shown");
    expect(view.frame().split("\n")[0]).toContain("Sessions · all");
    expect(view.frame()).not.toContain("/_");
    expect(view.selected()).toContain("Alpha");
  });

  it("does not open the session when Enter arrives in the same tick as o", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = drawMenu({ open, prepare: real.prepare });
    view.stdin.write("o");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    await tick(100);
    expect(open).not.toHaveBeenCalled();
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("confirms Here, return to Mirante after like Enter in the list: the same opener, the list back with its status", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = drawMenu({ open, prepare: real.prepare });
    await press(view.stdin, "j", "o", ENTER);
    await vi.waitFor(() => {
      expect(real.spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", expect.any(String)], cwd: "/work/app" });
      expect(view.frame()).toContain("claude exited with code 0.");
      expect(view.frame()).toContain("╭─ Details");
      expect(view.selected()).toContain("Beta");
    });
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0]?.[0].title).toBe("Beta");
  });

  it("opens once when Enter arrives twice in the same tick in the menu", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = drawMenu({ open, prepare: real.prepare });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(real.spawn).toHaveBeenCalledOnce();
  });

  it.each<[string, string, "open" | "quit"]>([
    ["1", "Here, return to Mirante after", "open"],
    ["2", "Here, quit Mirante after", "quit"],
  ])("picks the item directly with the digit %s", async (digit, _label, expected) => {
    const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
    const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "no" }));
    const view = drawMenu({ open, prepare });
    await press(view.stdin, "o", digit);
    await vi.waitFor(() => {
      if (expected === "open") expect(open).toHaveBeenCalledOnce();
      else expect(prepare).toHaveBeenCalledOnce();
    });
    expect(open).toHaveBeenCalledTimes(expected === "open" ? 1 : 0);
  });

  it("ignores a digit past the last item and a digit of 0", async () => {
    const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
    const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "no" }));
    const view = drawMenu({ open, prepare });
    await press(view.stdin, "o", "7", "0", "9");
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 1 Here, return to Mirante after"); });
    expect(open).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("uses the layout's menu on a short terminal: the menu keeps its six lines and the Details box stays hidden", async () => {
    const view = drawMenu({ height: 8 });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(8);
      expect(lines[0]).toContain("Alpha");
      expect(lines.slice(1)).toEqual([
        "> 1 Here, return to Mirante after", `  2 Here, quit Mirante after${" ".repeat(80 - 28 - 10)}ctrl+enter`, "  3 New tmux window (not inside tmux)",
        "  4 New tmux split (not inside tmux)", "  5 New iTerm2 tab (not in iTerm2)", "  6 New iTerm2 window (not in iTerm2)", MENU_HINTS,
      ]);
    });
    expect(view.frame()).not.toContain("Details");
  });
});

/** The app drawn with Ink's real render (no ink-testing-library), so that what it exits with can be read. */
function drawExiting(props: Partial<TuiProps> = {}) {
  const items = props.entries ?? [entry({ title: "Alpha", nativeSessionId: "alpha-id", projectPath: "/work/alpha" }), entry({ title: "Beta", nativeSessionId: "beta-id", projectPath: "/work/beta" })];
  const view = renderUntilExit(
    <App entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={async () => ""} prepare={async () => ({ refusal: "x" })} tmux={OUTSIDE} openTmux={async () => ""} iterm={NOT_ITERM} openIterm={async () => ""} inventory={async () => undefined} height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} {...props} />,
  );
  let exited: { value: unknown } | undefined;
  const done = view.waitUntilExit().then((value) => { exited = { value }; });
  return { ...view, done, exited: () => exited, running: () => view.stdin.listenerCount("readable") > 0 };
}

describe("App Here, quit Mirante after", () => {
  it("leaves Ink with the checked command, and starts nothing itself", async () => {
    const real = opener();
    const prepare = vi.fn(real.prepare);
    const view = drawExiting({ prepare });
    await press(view.stdin, "j", "o", "j", ENTER);
    await view.done;
    const result = view.exited()?.value;
    expect(isTuiResult(result)).toBe(true);
    expect(result).toEqual({ launch: { command: { command: CLAUDE, args: ["--resume", "beta-id"], cwd: "/work/beta" }, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    expect(prepare.mock.calls[0]?.[0].title).toBe("Beta");
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("has released the terminal when the exit settles, so the command can start then", async () => {
    let readableAtSpawn = -1;
    const spawn = vi.fn((): ChildOutcome => { readableAtSpawn = view.stdin.listenerCount("readable"); return { status: 7, signal: null, failed: false }; });
    const real = opener({ spawn });
    const view = drawExiting({ prepare: real.prepare });
    await press(view.stdin, "o", "2");
    await view.done;
    const result = view.exited()?.value;
    if (!isTuiResult(result)) throw new Error("the app did not exit with a command");
    expect(spawn).not.toHaveBeenCalled();
    const outcome = await runGuarded(result.launch.command, real.deps);
    expect(outcome).toEqual({ status: 7, signal: null, failed: false });
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "alpha-id"], cwd: "/work/alpha" });
    expect(readableAtSpawn).toBe(0);
  });

  it("starts a Codex session with codex resume <id> in its project directory", async () => {
    const real = opener();
    const view = drawExiting({ prepare: real.prepare, entries: [entry({ provider: "codex", nativeSessionId: "019a", projectPath: "/work/shop" })] });
    await press(view.stdin, "o", "2");
    await view.done;
    expect(view.exited()?.value).toEqual({ launch: { command: { command: CODEX, args: ["resume", "019a"], cwd: "/work/shop" }, program: "codex" } });
  });

  it("starts an OpenCode session with opencode --session <id> --standalone in its project directory", async () => {
    const real = opener();
    const view = drawExiting({ prepare: real.prepare, entries: [entry({ provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })] });
    await press(view.stdin, "o", "2");
    await view.done;
    expect(view.exited()?.value).toEqual({ launch: { command: { command: OPENCODE, args: ["--session", "ses_abc", "--standalone"], cwd: "/work/shop" }, program: "opencode" } });
  });

  it("draws no list after it has left: nothing is written once the exit has settled", async () => {
    const view = drawExiting({ prepare: opener().prepare });
    await press(view.stdin, "o", "2");
    await view.done;
    const written = view.frames.length;
    await tick(100);
    expect(view.frames).toHaveLength(written);
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the CLI is not found", { listers: [lister("claude-code", { cli: "not-found" })] }, {}, OPEN_TEXTS.notFound("claude")],
    ["the project directory is gone", { isDirectory: async () => false }, {}, OPEN_TEXTS.noDirectory],
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: the session ID is not valid."],
  ])("refuses on the status line when %s, and Mirante stays open", async (_label, deps, fields, text) => {
    const real = opener(deps);
    const view = drawExiting({ prepare: real.prepare, entries: [entry({ title: "Alpha", ...fields })] });
    await press(view.stdin, "o", "2");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(text); });
    expect(view.exited()).toBeUndefined();
    expect(view.running()).toBe(true);
    expect(real.spawn).not.toHaveBeenCalled();
    expect(view.lastFrame()).toContain("╭─ Details");
    expect(view.lastFrame()).not.toContain("-x");
    // The list takes keys again.
    await vi.waitFor(() => {
      view.stdin.write("o");
      expect(view.lastFrame()).toContain("Open in");
    });
  });

  it("starts nothing when the user quits while the check is still running", async () => {
    let found: (detection: CliDetection) => void = () => undefined;
    const slow: SessionLister = { ...lister("claude-code", { cli: "not-found" }), detect: () => new Promise<CliDetection>((resolve) => { found = resolve; }) };
    const real = opener({ listers: [slow] });
    const view = drawExiting({ prepare: real.prepare });
    await press(view.stdin, "o", "2", CTRL_C);
    await view.done;
    found({ cli: "found", path: CLAUDE });
    await tick(100);
    expect(view.exited()?.value).toBeUndefined();
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("checks and exits once when Enter arrives twice in the same tick", async () => {
    const real = opener();
    const prepare = vi.fn(real.prepare);
    const view = drawExiting({ prepare });
    await press(view.stdin, "o", "j");
    await vi.waitFor(() => { expect(menuSelected(view.lastFrame())).toBe("> 2 Here, quit Mirante after"); });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await view.done;
    expect(prepare).toHaveBeenCalledOnce();
    expect(isTuiResult(view.exited()?.value)).toBe(true);
  });

  it("quits with no result on q, without opening anything", async () => {
    const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "no" }));
    const view = drawExiting({ prepare });
    await press(view.stdin, "q");
    await view.done;
    expect(view.exited()?.value).toBeUndefined();
    expect(prepare).not.toHaveBeenCalled();
  });
});
