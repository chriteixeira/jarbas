import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { RunningRead, RunningSession, RunningStatus } from "../providers/running.js";
import type { TuiData } from "./app.js";
import { CTRL_C, ENTER, KITTY, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import type { OpenSession } from "../launch/open.js";
import { drawApp, here, listLive, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";

afterEach(() => { cleanup(); });

/** A running read the test answers: `answer(run, ...)` settles the run it names, once. An aborted run stays open until the test answers it, so a late answer can be sent. */
function fakeRunning() {
  const runs: { resolve: (sessions: RunningSession[]) => void; signal: AbortSignal }[] = [];
  const read = vi.fn<RunningRead>((signal) => new Promise((resolve) => { runs.push({ resolve, signal }); }));
  return {
    read, runs,
    answer: (run: number, sessions: RunningSession[]): void => { runs[run]?.resolve(sessions); },
    signal: (run: number): AbortSignal | undefined => runs[run]?.signal,
  };
}

const runningOf = (entry: CatalogEntry, status: RunningStatus): RunningSession => ({ provider: "claude-code", nativeId: entry.nativeSessionId, pid: 4242, status });
const sessionsLine = (view: { lines: () => string[] }): string => view.lines().find((line) => line.includes("1 · Sessions")) ?? "";

describe("App, running sessions", () => {
  it("reads once after the first draw, beside the start-up sync, never busy, and shows the count on Home and the mark in the list", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = drawApp({ entries: [alpha, here("Beta")], running: running.read, reload, syncOnMount: true });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    expect(reload).toHaveBeenCalledOnce(); // The sync runs too, and the read did not wait for it.
    running.answer(0, [runningOf(alpha, "busy")]);
    await vi.waitFor(() => { expect(sessionsLine(view)).toContain("Sessions (2, 1 running)"); });
    finish({ entries: [alpha, here("Beta")], notices: [] });
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Alpha"))).toContain("[busy]"); });
    expect(view.lines().find((line) => line.includes("Beta"))).not.toMatch(/\[(idle|busy|waiting)\]/);
  });

  it("reads nothing on the first start, before the setup is saved", async () => {
    const running = fakeRunning();
    const view = drawApp({ setup: undefined, running: running.read });
    await setupLive(view);
    expect(running.read).not.toHaveBeenCalled();
  });

  it("reads again each time the Sessions list opens from Home, and not when another area opens", async () => {
    const running = fakeRunning();
    const view = drawApp({ entries: [here("Alpha"), here("Beta")], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, []);
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    running.answer(1, []);
    await pressUntil(view.stdin, KITTY.escape, () => { expect(onHome(view)).toBe(true); });
    await enterArea(view, view.tree, "2"); // MCP servers: no running read.
    await pressUntil(view.stdin, KITTY.escape, () => { expect(onHome(view)).toBe(true); });
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(3); });
  });

  it("reads again on r, on Home and in the list, beside the sync and without waiting for it", async () => {
    const running = fakeRunning();
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const entries = [here("Alpha"), here("Beta")];
    const view = drawApp({ entries, running: running.read, reload });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, []);
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); }); // The sync has not ended: the read started beside it.
    running.answer(1, []);
    finish({ entries, notices: [] });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync:"); });
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(3); });
    running.answer(2, []);
    await pressUntil(view.stdin, "j", () => { expect(view.lines().some((line) => line.startsWith("│ ❯ ") && line.includes("Beta"))).toBe(true); });
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(reload).toHaveBeenCalledTimes(2); });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(4); });
  });

  it("aborts an older read when a newer one starts, and the older answer, late, never overwrites the newer one", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    const view = drawApp({ entries: [alpha, here("Beta")], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    await enterArea(view, view.tree); // A second read: the first is still running.
    await vi.waitFor(() => { expect(running.signal(0)?.aborted).toBe(true); });
    expect(running.read).toHaveBeenCalledOnce(); // The newer one waits for the older one to end.
    running.answer(0, [runningOf(alpha, "waiting")]); // Late: the read was aborted.
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    running.answer(1, [runningOf(alpha, "idle")]);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Alpha"))).toContain("[idle]"); });
    expect(view.frame()).not.toContain("[waiting]");
  });

  it("replaces the marks with each answer: an empty answer clears them", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    const view = drawApp({ entries: [alpha, here("Beta")], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, [runningOf(alpha, "busy")]);
    await vi.waitFor(() => { expect(sessionsLine(view)).toContain("1 running"); });
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    running.answer(1, []);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Alpha"))).not.toContain("[busy]"); });
  });

  it("hides the marks at once when a save unchecks Show running sessions, and starts no read for it", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    const view = drawApp({ entries: [alpha, here("Beta")], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, [runningOf(alpha, "busy")]);
    await vi.waitFor(() => { expect(sessionsLine(view)).toContain("Sessions (2, 1 running)"); });
    await view.homeLive();
    await enterArea(view, view.tree, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view); // The focus is on the last option, Check for updates.
    await press(view.stdin, "k", "k", " "); // Show running sessions off.
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Show running sessions"))).toContain("[ ]"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(sessionsLine(view)).toContain("Sessions (2)"); });
    expect(running.read).toHaveBeenCalledOnce();
  });

  it("aborts the read on quit, and a late answer draws nothing", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    const view = drawApp({ entries: [alpha], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    expect(running.signal(0)?.aborted).toBe(false);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(running.signal(0)?.aborted).toBe(true); });
    running.answer(0, [runningOf(alpha, "busy")]);
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
    expect(view.frame()).not.toContain("running)");
  });

  it("aborts the read in flight, and waits for it, before the terminal is handed over to open a session here", async () => {
    const running = fakeRunning();
    const atHandoff: boolean[] = [];
    const open = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push(running.signal(1)?.aborted ?? false); });
      return "opened";
    });
    const view = drawApp({ entries: [here("Alpha"), here("Beta")], running: running.read, open });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, []);
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); }); // Still running when Enter comes.
    await listLive(view);
    await press(view.stdin, ENTER); // Once: Enter is not a key to repeat.
    await vi.waitFor(() => { expect(running.signal(1)?.aborted).toBe(true); });
    running.answer(1, []); // The aborted read ends, as the real one does once its child is stopped.
    await vi.waitFor(() => { expect(atHandoff).toEqual([true]); });
  });

  it("aborts the read when the app goes away", async () => {
    const running = fakeRunning();
    const view = drawApp({ entries: [here("Alpha")], running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    view.unmount();
    expect(running.signal(0)?.aborted).toBe(true);
  });
});
