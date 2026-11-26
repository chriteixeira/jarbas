import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { OPEN_TEXTS, createOpener } from "../launch/open.js";
import type { LauncherDeps, OpenSession } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { CTRL_C, ENTER, entry, press } from "../../test/tui-fixtures.js";
import { App, STATUS } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

afterEach(() => { cleanup(); });

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";

function lister(provider: SessionLister["provider"], detection: CliDetection): SessionLister {
  return { provider, detect: async () => detection, list: async () => { throw new Error("the TUI test never lists"); } };
}

/** The real opener with a fake spawn, fake detection, and no file system or signal side effects. */
function opener(overrides: Partial<LauncherDeps> = {}) {
  const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
  const open = createOpener({
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX })],
    spawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0, ...overrides,
  });
  return { spawn, open };
}

function draw(props: Partial<TuiProps> = {}) {
  const reload = vi.fn(async (): Promise<TuiData> => ({ entries: props.entries ?? [], notices: [] }));
  const open = vi.fn<OpenSession>(async () => "claude exited with code 0.");
  const view = render(<App entries={[]} notices={[]} reload={reload} open={open} height={8} width={80} timeZone="UTC" home="/home/me" {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const selected = (): string => /^│ > .*$/m.exec(frame())?.[0] ?? "";
  return { ...view, reload, open, frame, selected };
}

describe("App", () => {
  it("shows one row per session with the first one selected", () => {
    const { frame } = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta" })] });
    expect(frame()).toContain("1/2 ─╮");
    expect(frame()).toContain("> 17/11/26 10:00  Claude  Alpha");
    expect(frame()).toContain("  17/11/26 10:00  Claude  Beta");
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
