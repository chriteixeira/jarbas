import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { press, cleanupUntilExit } from "../../test/tui-fixtures.js";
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
    expect(view.frame()).toMatch(/OpenCode\s+experimental\s+yes/);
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
