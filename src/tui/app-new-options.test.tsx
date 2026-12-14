import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, FIRST_START, KITTY, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { defaultSetup, newOptions, withAnnounced } from "../config/setup.js";
import type { NewOptionsInput, SetupChoice, SetupOption } from "../config/setup.js";
import type { AnnounceOptions } from "./hooks/use-new-options.js";

afterEach(() => { cleanup(); });

const OLD: NewOptionsInput = { setup: { saved: true, clis: ["claude-code"], features: ["sync"] } }; // Saved by 0.0.1: no offered list.
const LINE = " 3 new options added and enabled. Check Settings for details.";

/**
 * A config the test keeps between two starts of the app: each start gets the options to name from it as the CLI computes them (`newOptions`), and
 * `announce` records them in it as the CLI's write does (`withAnnounced`), or fails when `failing` is set. The spy (`calls`) only sees the options:
 * a `vi.fn` around the write itself would attach a handler to its promise and hide a rejection the app leaves unhandled.
 */
function fakeConfig(config: NewOptionsInput) {
  const state = { config, failing: false };
  const calls = vi.fn<(options: readonly SetupOption[]) => void>();
  const announce: AnnounceOptions = async (options) => {
    calls(options);
    if (state.failing) throw new Error("EACCES: the config cannot be written");
    const announced = withAnnounced(state.config.announced, options);
    if (announced !== undefined) state.config = { ...state.config, announced };
  };
  return { state, announce: calls, start: () => ({ newOptions: newOptions(state.config), announce }) };
}

describe("App, the line that names the options an update turned on", () => {
  it("shows the line on the first start after an upgrade and records it once; the line stays for that run, and the next start shows none", async () => {
    const config = fakeConfig(OLD);
    const first = drawApp(config.start());
    await vi.waitFor(() => { expect(first.lines()).toContain(LINE); });
    await vi.waitFor(() => { expect(config.announce).toHaveBeenCalledExactlyOnceWith(["running", "limits", "checkUpdates"]); });
    expect(config.state.config.announced).toEqual(["running", "limits", "checkUpdates"]);
    await first.homeLive();
    await enterArea(first, first.tree); // Sessions, and back: the line is still there.
    await pressUntil(first.stdin, KITTY.escape, () => { expect(onHome(first)).toBe(true); });
    expect(first.lines()).toContain(LINE);
    first.unmount();

    const second = drawApp(config.start());
    await second.homeLive();
    expect(second.frame()).not.toContain("Check Settings for details");
    expect(config.announce).toHaveBeenCalledOnce(); // Nothing new: the second start writes nothing.
  });

  it("drops the line after a Settings save in that run", async () => {
    const config = fakeConfig(OLD);
    const saveSetup = vi.fn<(choice: SetupChoice, syncOnStart?: boolean, checkUpdates?: boolean) => Promise<void>>(async () => undefined);
    const view = drawApp({ ...config.start(), saveSetup });
    await view.homeLive();
    expect(view.lines()).toContain(LINE);
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(saveSetup).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.frame()).not.toContain("Check Settings for details"); });
  });

  it("keeps the line after Escape from Settings without a save", async () => {
    const config = fakeConfig(OLD);
    const view = drawApp(config.start());
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await pressUntil(view.stdin, KITTY.escape, () => { expect(onHome(view)).toBe(true); });
    expect(view.lines()).toContain(LINE);
  });

  it("does not crash when the write fails and shows nothing more than the line, which the next start shows again", async () => {
    const config = fakeConfig(OLD);
    config.state.failing = true;
    const view = drawApp(config.start());
    await vi.waitFor(() => { expect(config.announce).toHaveBeenCalledOnce(); });
    // No handler is attached here: an unhandled rejection would fail the run, so this also proves the app handles it.
    await view.homeLive(); // A render after the failure: anything it set would show now.
    expect(view.lines()).toContain(LINE);
    expect(view.frame()).not.toMatch(/EACCES|could not|cannot|failed/i);
    expect(view.running()).toBe(true);
    view.unmount();
    config.state.failing = false;
    const next = drawApp(config.start());
    await vi.waitFor(() => { expect(next.lines()).toContain(LINE); });
  });

  it("shows no line and writes nothing on a first run, before and after the first save", async () => {
    const config = fakeConfig({ setup: defaultSetup() });
    const view = drawApp({ ...FIRST_START, ...config.start() });
    await setupLive(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(view.frame()).not.toContain("Check Settings for details");
    expect(config.announce).not.toHaveBeenCalled();
  });

  it("does not hold up the account read at start: it starts while the write still runs", async () => {
    const announce = vi.fn<AnnounceOptions>(() => new Promise<void>(() => undefined)); // Never settles.
    const view = drawApp({ newOptions: ["limits"], announce, setup: { clis: ["claude-code", "codex"], features: ["sync", "limits"] } });
    await vi.waitFor(() => { expect(announce).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    expect(view.lines()).toContain(" New and enabled: Show usage limits. Check Settings for details.");
  });
});
