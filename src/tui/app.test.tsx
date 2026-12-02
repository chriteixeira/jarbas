import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { OPEN_TEXTS } from "../launch/open.js";
import type { LauncherDeps, OpenSession } from "../launch/open.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { CTRL_C, ENTER, entry, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { CLAUDE, lister, opener, draw } from "../../test/app-fixtures.js";
import { STATUS } from "./app.js";
import type { TuiData } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App", () => {
  it("shows one row per session with the first one selected", async () => {
    const { frame } = await draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })] });
    expect(frame()).toContain("1/2 ─╮");
    expect(frame()).toContain("> 17/11/26 10:00  Claude    Alpha");
    expect(frame()).toContain("  17/11/26 10:00  Claude    Beta");
  });

  it("says so when there are no sessions", async () => {
    expect((await draw()).frame()).toContain("No sessions.");
  });

  it("shows the sync notices on the status line", async () => {
    expect((await draw({ notices: ["Discovery is off until you consent."] })).frame()).toContain("Discovery is off until you consent.");
  });

  it("uses the full height", async () => {
    expect((await draw({ height: 10 })).frame().split("\n")).toHaveLength(10);
  });

  it("quits on Ctrl+C in the list", async () => {
    const view = await draw({ entries: [entry({ title: "Alpha" })] });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
  });

  it("quits on Ctrl+C, also while searching", async () => {
    const view = await draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })] });
    expect(view.stdin.listenerCount("readable")).toBeGreaterThan(0);
    await press(view.stdin, "/", CTRL_C);
    await vi.waitFor(() => { expect(view.stdin.listenerCount("readable")).toBe(0); });
    const after = view.frame();
    await press(view.stdin, "x", "j");
    expect(view.frame()).toBe(after);
  });

  it("quits on q", async () => {
    const view = await draw({ entries: [entry({ title: "Alpha" })] });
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

  it("starts on the scope folder when it has sessions, without a status text", async () => {
    const view = await draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/1 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).not.toContain("Elsewhere");
  });

  it("starts on the whole machine, and says so once on the status line, when the default scope has nothing", async () => {
    const view = await draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/1 ─╮$/);
    expect(view.frame()).toContain(STATUS.noneHere);
    expect(view.frame()).toContain("Elsewhere");
    // Once: the next status replaces it, and the view stays where it is.
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(title(view)).toContain("Sessions · all");
  });

  it("shows the fixed text before the sync notices", async () => {
    const view = await draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, notices: ["Discovery is off until you consent."] });
    expect(view.frame()).toContain(`${STATUS.noneHere}  Discovery is off until you consent.`.slice(0, 78));
  });

  it("does not claim sessions are shown when the catalog has none, and keeps the sync notice whole", async () => {
    const view = await draw({ entries: [], scope: { folder: FOLDER, mode: "here" }, notices: ["Discovery is off until you consent."] });
    expect(title(view)).toContain("Sessions · all");
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("Discovery is off until you consent.");
  });

  it("treats a folder with only missing sessions as empty", async () => {
    const view = await draw({ entries: [entry({ title: "Gone", projectPath: FOLDER, missing: true }), elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(view.frame()).toContain(STATUS.noneHere);
  });

  it("counts a folder with only archived sessions as having sessions", async () => {
    const view = await draw({ entries: [entry({ title: "Old", projectPath: FOLDER, archived: true }), elsewhere], scope: { folder: FOLDER, mode: "here" }, height: 10 });
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("No sessions to show. Press a to show archived ones.");
  });

  it("stays scoped for --path even when the folder has nothing, without the text", async () => {
    const view = await draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "path" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 0\/0 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    expect(view.frame()).toContain("No sessions in this folder. Press s to show all.");
  });

  it("starts on the whole machine for --global, without the text, and s goes to the folder", async () => {
    const view = await draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "global" }, height: 10 });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/2 ─╮$/);
    expect(view.frame()).not.toContain(STATUS.noneHere);
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(title(view)).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/1 ─╮$/); });
  });

  it("keeps the view when a reload brings sessions to a folder that had none", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [here, elsewhere], notices: [] }));
    const view = await draw({ entries: [elsewhere], scope: { folder: FOLDER, mode: "here" }, reload, height: 10 });
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(title(view)).toMatch(/^╭─ Sessions · all ─+ 1\/2 ─╮$/);
  });

  it("keeps the whole catalog behind the scope: a reload shows new sessions of both views", async () => {
    const later = entry({ title: "Later", projectPath: `${FOLDER}/sub` });
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [here, elsewhere, later], notices: [] }));
    const view = await draw({ entries: [here, elsewhere], scope: { folder: FOLDER, mode: "here" }, reload, height: 10 });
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
    const view = await draw({ entries: items, open });
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => {
      expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "beta-id"], cwd: "/work/beta" });
      expect(view.frame()).toContain("claude exited with code 0.");
    });
  });

  it("shows the signal that ended the child", async () => {
    const { open } = opener({ spawn: () => ({ status: null, signal: "SIGTERM", failed: false }) });
    const view = await draw({ entries: [entry()], open });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("claude ended by signal SIGTERM.");
    });
  });

  it("returns to the list with the selection and the search kept", async () => {
    const { spawn, open } = opener();
    const items = [entry({ title: "Fix login" }), entry({ title: "Write docs" }), entry({ title: "Login page" })];
    const view = await draw({ entries: items, open });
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
    ["the session ID reads as an option", {}, { nativeSessionId: "-x" }, "Cannot open: the session ID is not valid."],
  ])("refuses on the status line when %s, and starts nothing", async (_label, deps, fields, text) => {
    const { spawn, open } = opener(deps);
    const view = await draw({ entries: [entry({ title: "Alpha", ...fields })], open });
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
    const view = await draw({ entries: [entry()], open });
    await press(view.stdin, ENTER, CTRL_C);
    found({ cli: "found", path: CLAUDE });
    await expect(open.mock.results[0]?.value).resolves.toBe(OPEN_TEXTS.handoffFailed);
    expect(real.spawn).not.toHaveBeenCalled();
  });

  it("opens once when Enter arrives twice in the same tick", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = await draw({ entries: [entry({ title: "Alpha" })], open });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(real.spawn).toHaveBeenCalledOnce();
  });

  it("runs only the open when r follows Enter in the same tick", async () => {
    const real = opener();
    const open = vi.fn(real.open);
    const view = await draw({ entries: [entry({ title: "Alpha" })], open });
    view.stdin.write(ENTER);
    view.stdin.write("r");
    await vi.waitFor(() => { expect(view.frame()).toContain("claude exited with code 0."); });
    expect(open).toHaveBeenCalledOnce();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("runs only the sync when Enter follows r in the same tick", async () => {
    const view = await draw({ entries: [entry({ title: "Alpha" })] });
    view.stdin.write("r");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(view.reload).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("ignores list keys while opening", async () => {
    let finish: (line: string) => void = () => undefined;
    const open = vi.fn<OpenSession>(() => new Promise<string>((resolve) => { finish = resolve; }));
    const view = await draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })], open });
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
    const view = await draw({ entries: items, reload });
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
    const view = await draw({ entries: [entry({ title: "Stale" })], reload });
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
    const view = await draw({ reload });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("sync skipped, codex listing timed out");
    });
  });

  it("keeps the selected session selected after the reload moves it", async () => {
    const [a, b, c] = [entry({ title: "A" }), entry({ title: "B" }), entry({ title: "C" })] as [CatalogEntry, CatalogEntry, CatalogEntry];
    const moved = { ...b, native: { updatedAt: "2026-11-25T10:00:00.000Z" } };
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [a, moved, c], notices: [] }));
    const view = await draw({ entries: [a, b, c], reload });
    await press(view.stdin, "j", "r");
    await vi.waitFor(() => {
      expect(view.frame().split("\n")[3]).toContain("B");
      expect(view.selected()).toContain("B");
    });
  });

  it("shows a fixed text when the reload fails, and keeps the old list", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => { throw new Error("Catalog /secret/path is invalid"); });
    const view = await draw({ entries: [entry({ title: "Kept" })], reload });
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
    const view = await draw({ entries: items, reload });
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
