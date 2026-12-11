import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { runGuarded } from "../launch/open.js";
import type { LauncherDeps, OpenSession, PrepareOpen } from "../launch/open.js";
import type { ChildOutcome } from "../launch/spawn.js";
import { CTRL_C, ENTER, ESCAPE, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, enterArea, entry, press, pressUntil, renderUntilExit, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { CLAUDE, OUTSIDE, NOT_ITERM, INSIDE, opener } from "../../test/app-fixtures.js";
import { drawSessions } from "../../test/home-app-fixtures.js";
import { App } from "./app.js";
import type { TuiProps } from "./app.js";
import { isTuiResult } from "./screens/sessions/result.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const MENU_HINTS = " enter open · 1-9 pick · esc close · ↑↓ jk move";

/** The selected line of the "Open in" menu, such as `> 1 Here, return to Jarbas after`, or "". */
const menuSelected = (frame: string): string => /^│ (> [1-9] .*?)(?: {2,}(?:ctrl|shift)\+enter)? *│$/m.exec(frame)?.[1] ?? "";

function drawMenu(props: Partial<TuiProps> = {}) {
  return drawSessions({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })], scope: GLOBAL_SCOPE, ...props });
}

describe("App Open in menu", () => {
  it("opens on o in place of the Details box, with the six targets, the first selected, and the menu's keys in the hints", async () => {
    const view = await drawMenu();
    expect(view.frame()).toContain("╭─ Details");
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("╭─ Open in ");
      expect(view.frame()).not.toContain("Details");
      expect(menuSelected(view.frame())).toBe("> 1 Here, return to Jarbas after");
      expect(view.frame()).toContain("  2 Here, quit Jarbas after");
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
    const view = await drawMenu();
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(24);
      const at = lines.findIndex((line) => line.startsWith("╭─ Open in"));
      expect(lines.slice(at, at + 8)).toEqual([
        `╭─ Open in ${"─".repeat(68)}╮`,
        menuLine(true, "1 Here, return to Jarbas after"),
        menuLine(false, "2 Here, quit Jarbas after", "ctrl+enter"),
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
    const view = await drawMenu({ tmux: INSIDE });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(24);
      const at = lines.findIndex((line) => line.startsWith("╭─ Open in"));
      expect(lines.slice(at, at + 8)).toEqual([
        `╭─ Open in ${"─".repeat(68)}╮`,
        menuLine(true, "1 Here, return to Jarbas after"),
        menuLine(false, "2 Here, quit Jarbas after", "ctrl+enter"),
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
    const view = await drawMenu({ tmux: { available: false, reason: "tmux not found" } });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("3 New tmux window (tmux not found)");
      expect(view.frame()).toContain("4 New tmux split (tmux not found)");
    });
  });

  it("does nothing on o when there is no session", async () => {
    const view = await drawSessions({ entries: [], scope: GLOBAL_SCOPE });
    await press(view.stdin, "o", "j");
    await vi.waitFor(() => { expect(view.frame()).toContain("Details"); });
    expect(view.frame()).not.toContain("Open in");
  });

  it("turns the list's keys off while open: j, /, r, g, and a change nothing in the list", async () => {
    const view = await drawMenu();
    await press(view.stdin, "o", "/", "r", "a", "G");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.selected()).toContain("Alpha");
    expect(view.frame().split("\n").at(-2)).not.toContain("_");
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it.each([
    ["Escape", ESCAPE],
    ["q", "q"],
  ])("closes on %s without opening anything or quitting Jarbas", async (_name, key) => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = await drawMenu({ open, prepare: real.prepare });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    view.rerender(view.tree); // The menu takes keys only once its effects ran.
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
    const view = await drawMenu();
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
  });

  it("ignores o and q arriving in the same tick: the menu opens and Jarbas is still running", async () => {
    const view = await drawMenu();
    view.stdin.write("o");
    view.stdin.write("q");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    // Escape closing the menu is the positive marker that Jarbas is still taking keys, and that the `q` neither quit nor closed the menu.
    await pressUntil(view.stdin, ESCAPE, () => { expect(view.frame()).not.toContain("Open in"); });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
  });

  it("does not let the list's own keys act when they arrive in the same tick as o", async () => {
    const view = await drawMenu();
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
    const view = await drawMenu({ open, prepare: real.prepare });
    view.stdin.write("o");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    // Escape closing the menu is the marker that the Enter before it was handled (an open starts synchronously, so it would be recorded by now).
    await pressUntil(view.stdin, ESCAPE, () => { expect(view.frame()).not.toContain("Open in"); });
    expect(open).not.toHaveBeenCalled();
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("confirms Here, return to Jarbas after like Enter in the list: the same opener, the list back with its status", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = await drawMenu({ open, prepare: real.prepare });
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
    const view = await drawMenu({ open, prepare: real.prepare });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    view.rerender(view.tree); // The menu takes keys only once its effects ran.
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(real.spawn).toHaveBeenCalledOnce();
  });

  it.each<[string, string, "open" | "quit"]>([
    ["1", "Here, return to Jarbas after", "open"],
  ])("picks the item directly with the digit %s", async (digit, _label, expected) => {
    const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
    const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "no" }));
    const view = await drawMenu({ open, prepare });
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
    const view = await drawMenu({ open, prepare });
    await press(view.stdin, "o", "7", "0", "9");
    await vi.waitFor(() => { expect(menuSelected(view.frame())).toBe("> 1 Here, return to Jarbas after"); });
    expect(open).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("uses the layout's menu on a short terminal: the menu keeps its six lines and the Details box stays hidden", async () => {
    const view = await drawMenu({ height: 8 });
    await press(view.stdin, "o");
    await vi.waitFor(() => {
      const lines = view.frame().split("\n");
      expect(lines).toHaveLength(8);
      expect(lines[0]).toContain("Alpha");
      expect(lines.slice(1)).toEqual([
        "> 1 Here, return to Jarbas after", `  2 Here, quit Jarbas after${" ".repeat(80 - 27 - 10)}ctrl+enter`, "  3 New tmux window (not inside tmux)",
        "  4 New tmux split (not inside tmux)", "  5 New iTerm2 tab (not in iTerm2)", "  6 New iTerm2 window (not in iTerm2)", MENU_HINTS,
      ]);
    });
    expect(view.frame()).not.toContain("Details");
  });
});

/** The app drawn with Ink's real render (no ink-testing-library), so that what it exits with can be read. */
async function drawExiting(props: Partial<TuiProps> = {}) {
  const items = props.entries ?? [entry({ title: "Alpha", nativeSessionId: "0a1fa000-0000-4000-8000-000000000001", projectPath: "/work/alpha" }), entry({ title: "Beta", nativeSessionId: "0be7a000-0000-4000-8000-000000000002", projectPath: "/work/beta" })];
  const tree = (
    <App {...SAVED_SETUP} entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={async () => ""} prepare={async () => ({ refusal: "x" })} tmux={OUTSIDE} openTmux={async () => ""} iterm={NOT_ITERM} openIterm={async () => ""} {...NO_PROBES} height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} {...props} />
  );
  const view = renderUntilExit(tree);
  await enterArea(view, tree);
  let exited: { value: unknown } | undefined;
  const done = view.waitUntilExit().then((value) => { exited = { value }; });
  return { ...view, done, exited: () => exited, running: () => view.stdin.listenerCount("readable") > 0 };
}

describe("App Here, quit Jarbas after", () => {
  it("leaves Ink with the checked command, and starts nothing itself", async () => {
    const real = opener();
    const prepare = vi.fn(real.prepare);
    const view = await drawExiting({ prepare });
    await press(view.stdin, "j", "o", "j", ENTER);
    await view.done;
    const result = view.exited()?.value;
    expect(isTuiResult(result)).toBe(true);
    expect(result).toEqual({ launch: { command: { command: CLAUDE, args: ["--resume", "0be7a000-0000-4000-8000-000000000002"], cwd: "/work/beta" }, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    expect(prepare.mock.calls[0]?.[0].title).toBe("Beta");
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("has released the terminal when the exit settles, so the command can start then", async () => {
    let readableAtSpawn = -1;
    const spawn = vi.fn((): ChildOutcome => { readableAtSpawn = view.stdin.listenerCount("readable"); return { status: 7, signal: null, failed: false }; });
    const real = opener({ spawn });
    const view = await drawExiting({ prepare: real.prepare });
    await press(view.stdin, "o", "2");
    await view.done;
    const result = view.exited()?.value;
    if (!isTuiResult(result)) throw new Error("the app did not exit with a command");
    expect(spawn).not.toHaveBeenCalled();
    const outcome = await runGuarded(result.launch.command, real.deps);
    expect(outcome).toEqual({ status: 7, signal: null, failed: false });
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "0a1fa000-0000-4000-8000-000000000001"], cwd: "/work/alpha" });
    expect(readableAtSpawn).toBe(0);
  });

  it("draws no list after it has left: nothing is written once the exit has settled", async () => {
    const view = await drawExiting({ prepare: opener().prepare });
    await press(view.stdin, "o", "2");
    await view.done;
    const written = view.frames.length;
    // Nothing is left to draw, so there is no positive marker: the event loop is turned a fixed number of times (not a wall-clock wait) so that anything pending would have drawn.
    for (let turn = 0; turn < 20; turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
    expect(view.frames).toHaveLength(written);
  });

  it.each<[string, Partial<LauncherDeps>, Partial<CatalogEntry>, string]>([
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: this session has an ID that Jarbas does not accept."],
  ])("refuses on the status line when %s, and Jarbas stays open", async (_label, deps, fields, text) => {
    const real = opener(deps);
    const view = await drawExiting({ prepare: real.prepare, entries: [entry({ title: "Alpha", ...fields })] });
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

  it("checks and exits once when Enter arrives twice in the same tick", async () => {
    const real = opener();
    const prepare = vi.fn(real.prepare);
    const view = await drawExiting({ prepare });
    await press(view.stdin, "o", "j");
    await vi.waitFor(() => { expect(menuSelected(view.lastFrame())).toBe("> 2 Here, quit Jarbas after"); });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await view.done;
    expect(prepare).toHaveBeenCalledOnce();
    expect(isTuiResult(view.exited()?.value)).toBe(true);
  });

  it("does not quit on q in the list: the open after it still leaves Ink with its command", async () => {
    const real = opener();
    const view = await drawExiting({ prepare: real.prepare });
    await press(view.stdin, "q", "o", "2");
    await view.done;
    expect(isTuiResult(view.exited()?.value)).toBe(true); // A quit by the `q` would have left no result.
  });
});
