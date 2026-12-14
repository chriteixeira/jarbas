import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { CTRL_C, ESCAPE, FIRST_START, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import type { UpdateCheck, UpdateNotice } from "../update/check.js";
import { UPDATE_COMMANDS } from "../update/install-method.js";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const NOTICE: UpdateNotice = { version: "0.0.2", command: UPDATE_COMMANDS.npm };
const LINE = " Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest";

/** An update check the test answers: `answer` settles a run (the first by default), and `signal` is the one that run was given. */
function fakeUpdates() {
  const settles: ((notice: UpdateNotice | undefined) => void)[] = [];
  const fails: ((error: Error) => void)[] = [];
  const check = vi.fn<UpdateCheck>(() => new Promise((resolve, reject) => {
    settles.push(resolve);
    fails.push(reject);
  }));
  return {
    check,
    answer: (notice: UpdateNotice | undefined, run = 0) => { settles[run]?.(notice); },
    fail: (error: Error, run = 0) => { fails[run]?.(error); },
    signal: (run = 0) => check.mock.calls[run]?.[0],
  };
}

/** Sessions with the real `1` key, then Home with Escape: the app was away from Home and is back. */
async function leaveAndReturn(view: Awaited<ReturnType<typeof startedApp>>): Promise<void> {
  await enterArea(view, view.tree);
  await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
}

/**
 * Proof that a render came after what the test just settled: a `j` moves Home's selection, and the frame that shows it was drawn from the state of
 * that moment. (`homeLive` is no marker here: its text may already be on screen.)
 */
async function renderedAfter(view: Awaited<ReturnType<typeof startedApp>>): Promise<void> {
  const before = view.selected();
  await pressUntil(view.stdin, "j", () => { expect(view.selected()).not.toBe(before); });
}

/** An app on Home whose first update check has started. */
async function startedApp() {
  const updates = fakeUpdates();
  const view = drawApp({ updates: updates.check });
  await vi.waitFor(() => { expect(updates.check).toHaveBeenCalledOnce(); });
  await view.homeLive();
  return Object.assign(view, { updates });
}

describe("App, the update check", () => {
  it("starts once after the first draw, never makes Home busy, and shows the line when a newer version comes back", async () => {
    const updates = fakeUpdates();
    const view = drawApp({ updates: updates.check });
    await vi.waitFor(() => { expect(updates.check).toHaveBeenCalledOnce(); });
    expect(onHome(view)).toBe(true); // Home is drawn and takes keys while the check runs.
    await view.homeLive();
    expect(view.lines()).not.toContain(LINE);
    updates.answer(NOTICE);
    await vi.waitFor(() => { expect(view.lines()).toContain(LINE); });
    expect(updates.check).toHaveBeenCalledOnce();
  });

  it.each([
    ["nothing newer", (updates: ReturnType<typeof fakeUpdates>) => { updates.answer(undefined); }],
    ["a rejection (never expected: the check catches everything)", (updates: ReturnType<typeof fakeUpdates>) => { updates.fail(new Error("socket hang up")); }],
  ])("draws nothing for %s, and no error text", async (_name, settle) => {
    const updates = fakeUpdates();
    const view = drawApp({ updates: updates.check });
    await vi.waitFor(() => { expect(updates.check).toHaveBeenCalledOnce(); });
    const before = view.frame();
    settle(updates);
    await view.homeLive(); // A render after the check settled: anything it set would show now.
    expect(view.frame()).not.toContain("available");
    expect(view.frame()).not.toContain("socket");
    expect(before).not.toContain("available");
  });

  it("does not start on the first start, before the setup is saved", async () => {
    const updates = fakeUpdates();
    const view = drawApp({ ...FIRST_START, updates: updates.check });
    await setupLive(view); // The Setup screen takes keys: its first draw and its effects have run.
    expect(updates.check).not.toHaveBeenCalled();
  });

  it("aborts the check on quit, and a late answer draws nothing", async () => {
    const updates = fakeUpdates();
    const view = drawApp({ updates: updates.check });
    await vi.waitFor(() => { expect(updates.check).toHaveBeenCalledOnce(); });
    expect(updates.signal()?.aborted).toBe(false);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(updates.signal()?.aborted).toBe(true); });
    updates.answer(NOTICE);
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
    expect(view.frame()).not.toContain("available");
  });

  it("aborts the check when the app goes away", async () => {
    const updates = fakeUpdates();
    const view = drawApp({ updates: updates.check });
    await vi.waitFor(() => { expect(updates.check).toHaveBeenCalledOnce(); });
    view.unmount();
    expect(updates.signal()?.aborted).toBe(true);
  });

  it("checks again each time the user comes back to Home from another area", async () => {
    const view = await startedApp();
    await leaveAndReturn(view);
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(2); });
    await leaveAndReturn(view);
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(3); });
  });

  it("checks again when Settings is left for Home, and not while the Setup screen is shown", async () => {
    const view = await startedApp();
    await enterArea(view, view.tree, "4");
    await setupLive(view);
    expect(onSetup(view)).toBe(true);
    expect(view.updates.check).toHaveBeenCalledOnce(); // Entering an area is not coming back to Home.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(2); });
  });

  it("does not check on a timer: hours pass on Home and no second check starts", async () => {
    const view = await startedApp();
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);
    await view.homeLive(); // A positive marker after the time passed: Home still draws and takes keys.
    expect(view.updates.check).toHaveBeenCalledOnce();
  });

  it("keeps a notice that is shown when a later check finds nothing", async () => {
    const view = await startedApp();
    view.updates.answer(NOTICE);
    await vi.waitFor(() => { expect(view.lines()).toContain(LINE); });
    await leaveAndReturn(view);
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(2); });
    view.updates.answer(undefined, 1);
    await renderedAfter(view); // A render after the second check settled: a notice it took away would be gone now.
    expect(view.lines()).toContain(LINE);
  });

  it("shows the notice a later check brings", async () => {
    const view = await startedApp();
    view.updates.answer(undefined);
    await leaveAndReturn(view);
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(2); });
    expect(view.lines()).not.toContain(LINE);
    view.updates.answer(NOTICE, 1);
    await vi.waitFor(() => { expect(view.lines()).toContain(LINE); });
  });

  it("aborts the check in flight when a new one starts, and its late answer draws nothing", async () => {
    const view = await startedApp();
    await leaveAndReturn(view);
    await vi.waitFor(() => { expect(view.updates.check).toHaveBeenCalledTimes(2); });
    expect(view.updates.signal(0)?.aborted).toBe(true);
    expect(view.updates.signal(1)?.aborted).toBe(false);
    view.updates.answer(NOTICE, 0);
    await renderedAfter(view);
    expect(view.lines()).not.toContain(LINE);
  });

  it("does not check on return to Home after Jarbas started without a saved setup", async () => {
    const updates = fakeUpdates();
    const view = drawApp({ ...FIRST_START, updates: updates.check });
    await setupLive(view);
    expect(updates.check).not.toHaveBeenCalled();
  });
});
