import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { press, cleanupUntilExit, enterArea, entry } from "../../test/tui-fixtures.js";
import { drawApp, drawSessions, here, listLive, onHome } from "../../test/home-app-fixtures.js";
import { STATUS } from "./app.js";
import type { TuiData } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];

describe("App, r on Home", () => {
  it("syncs and runs the version checks again from `checking`, and says so on the sync line", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = drawApp({ reload, sync: { kind: "manual" } });
    await view.homeLive();
    expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not checked/);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: running"); });
    expect(view.frame()).toMatch(/OpenCode\s+experimental\s+checking/); // Back to `checking`, not the old result.
    expect(view.versions.probe).toHaveBeenCalledOnce(); // The checks start again only after the sync has ended.
    expect(view.lines().at(-1)).toBe(" ctrl+c quit");
    finish({ entries: [], notices: ["a"], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished at 10:05 (1 notice)"); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); });
    expect(view.lines().at(-1)).toBe(" enter open · r sync · ? details · ↑↓ jk move · q quit");
  });

  it("ignores Enter, a digit, and q while it syncs, and a second r in the same tick", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = drawApp({ reload });
    await view.homeLive();
    view.stdin.write("r");
    view.stdin.write("r");
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: running"); });
    await press(view.stdin, "\r", "1", "2", "q", "r");
    expect(onHome(view)).toBe(true);
    expect(view.running()).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(view.versions.probe).toHaveBeenCalledOnce();
    finish({ entries: [], notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished at 10:05"); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); });
  });

  it("says the fixed failure text on the sync line when the reload fails", async () => {
    const view = drawApp({ reload: async () => { throw new Error("boom /Users/someone"); } });
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.lines()).toContain(` ${STATUS.reloadFailed}`); });
    expect(view.frame()).not.toContain("boom");
  });

  it("runs the checks again and drops what the earlier run reports late", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); }, { timeout: 3000 });
    view.versions.emit(0, { provider: "codex", version: { state: "version", version: "9.9.9" } });
    view.versions.emit(1, { provider: "codex", version: { state: "version", version: "1.1.1" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("1.1.1"); });
    expect(view.frame()).not.toContain("9.9.9");
  });
});

describe("App, r in the Sessions area", () => {
  it("syncs as before, and does not run the version checks again", async () => {
    const view = await drawSessions({ entries: TWO() });
    await listLive(view);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
    expect(view.versions.probe).toHaveBeenCalledOnce();
  });
});

describe("App, the list's status after a sync that was not started in it", () => {
  it("does not say Sync finished in the list after r on Home", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: TWO(), notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } }));
    const view = drawApp({ entries: TWO(), reload, sync: { kind: "manual" } });
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished at 10:05"); }); // Home's own line says it.
    await enterArea(view, view.tree);
    await listLive(view);
    expect(view.frame()).not.toContain(STATUS.synced);
  });

  it("does not say it after the start-up sync either, and says it after r in the list", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: TWO(), notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } }));
    const view = drawApp({ entries: TWO(), reload, syncOnMount: true });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished at 10:05"); });
    await enterArea(view, view.tree);
    await listLive(view);
    expect(view.frame()).not.toContain(STATUS.synced);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.frame()).toContain(STATUS.synced); });
  });
});

describe("App, the start-up sync (syncOnMount)", () => {
  it("draws Home first, then syncs once, as the refresh after a save; keys are off as during r; the version checks start after it", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = drawApp({ reload, syncOnMount: true, entries: TWO() });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: running"); });
    expect(onHome(view)).toBe(true);
    expect(view.frame()).toContain("Sessions (2)"); // The stored entries, before the sync has ended.
    expect(view.lines().at(-1)).toBe(" ctrl+c quit");
    await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
    expect(reload).toHaveBeenCalledWith(false); // Not explicit: it obeys Sync on start.
    expect(view.frame()).toMatch(/OpenCode\s+experimental\s+checking/);
    expect(view.versions.probe).not.toHaveBeenCalled(); // No version check next to the sync.
    await press(view.stdin, "\r", "1", "q", "r");
    expect(onHome(view)).toBe(true);
    expect(view.running()).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    finish({ entries: [here("Alpha")], notices: ["a"], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished at 10:05 (1 notice)"); });
    expect(view.frame()).toContain("Sessions (1)");
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
    expect(view.lines().at(-1)).toBe(" enter open · r sync · ? details · ↑↓ jk move · q quit");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does not sync at start without it: the version checks start with the first paint", async () => {
    const view = drawApp({ entries: TWO() });
    await view.homeLive();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("keeps the fallback to all sessions on the status line, before what the sync says", async () => {
    const elsewhere = entry({ title: "Elsewhere", projectPath: "/home/me/other" });
    const view = drawApp({ syncOnMount: true, entries: [elsewhere], scope: { folder: "/home/me/project/jarbas", mode: "here" }, reload: async () => ({ entries: [elsewhere], notices: ["a notice"] }) });
    await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("q quit"); }); // The sync has ended: Home takes keys again.
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(view.frame()).toContain(`${STATUS.noneHere}  a notice`); });
  });
});
