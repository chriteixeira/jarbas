import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { CTRL_C, FIRST_START, press } from "../../test/tui-fixtures.js";
import { drawApp, onHome, setupLive } from "../../test/home-app-fixtures.js";
import type { UpdateCheck, UpdateNotice } from "../update/check.js";
import { UPDATE_COMMANDS } from "../update/install-method.js";

afterEach(() => { cleanup(); });

const NOTICE: UpdateNotice = { version: "0.0.2", command: UPDATE_COMMANDS.npm };
const LINE = " Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest";

/** An update check the test answers: `answer` settles the one run, and `signal` is the one it was given. */
function fakeUpdates() {
  let settle: (notice: UpdateNotice | undefined) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const check = vi.fn<UpdateCheck>(() => new Promise((resolve, reject) => {
    settle = resolve;
    fail = reject;
  }));
  return { check, answer: (notice: UpdateNotice | undefined) => { settle(notice); }, fail: (error: Error) => { fail(error); }, signal: () => check.mock.calls[0]?.[0] };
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
});
