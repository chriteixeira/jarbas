import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { Provider } from "../catalog/catalog.js";
import type { SetupChoice } from "../config/setup.js";
import { ENTER, KITTY, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, here, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { opt as option } from "../../test/setup-screen-fixtures.js";

afterEach(() => { cleanup(); });

const FIRST = { setup: undefined, installed: new Set<Provider>(["claude-code", "opencode"]) };

function firstStart(props: Parameters<typeof drawApp>[0] = {}) {
  const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => undefined);
  const view = drawApp({ ...FIRST, saveSetup, ...props, entries: [here("Alpha"), here("Beta")] });
  return { ...view, saveSetup };
}

describe("App on its first start (no saved setup)", () => {
  it("starts on the Setup screen with the defaults for what was found: found and stable CLIs and Sync sessions checked, the rest unchecked", () => {
    const view = firstStart();
    expect(view.lines()[0]).toBe("   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀"); // The art header of the first start.
    expect(view.frame()).toContain("Welcome to Jarbas.");
    expect(option(view, "Claude Code")).toBe(" > [x] Claude Code");
    expect(option(view, "Codex")).toBe("   [ ] Codex  (not found)");
    expect(option(view, "OpenCode")).toBe("   [ ] OpenCode  experimental");
    expect(option(view, "Sync sessions")).toBe("   [x] Sync sessions");
    expect(option(view, "Read MCP servers")).toBe("   [ ] Read MCP servers");
    expect(option(view, "Read skills")).toBe("   [ ] Read skills");
    expect(onHome(view)).toBe(false);
  });

  it("runs nothing before the first save: no version check, no sync, no MCP read, and nothing saved", async () => {
    const view = firstStart();
    await setupLive(view); // Keys were handled: anything that was going to start has started.
    await press(view.stdin, " ", "k"); // A box was toggled: still nothing is saved.
    expect(view.versions.probe).not.toHaveBeenCalled();
    expect(view.mcp.probe).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.saveSetup).not.toHaveBeenCalled();
  });

  it("quits on q and on Ctrl+C without saving, so the screen comes back at the next start", async () => {
    for (const quit of ["q", "\u0003"]) {
      const view = firstStart();
      await setupLive(view);
      await press(view.stdin, quit);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
      expect(view.saveSetup).not.toHaveBeenCalled();
      expect(view.reload).not.toHaveBeenCalled();
      expect(view.versions.probe).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("saves on Enter exactly what is checked, goes to Home, and only then starts the version checks and refreshes under the new choice, obeying the sync mode", async () => {
    const view = firstStart();
    await setupLive(view);
    await press(view.stdin, " "); // Read skills on.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.saveSetup).toHaveBeenCalledExactlyOnceWith({ clis: ["claude-code"], features: ["sync", "skills"] }); });
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledExactlyOnceWith(false); }); // Not explicit: a manual sync mode stays manual.
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
    expect(view.mcp.probe).not.toHaveBeenCalled();
    expect(view.lines().find((line) => line.startsWith(" > 1 Sessions"))).toBeDefined();
  });

  it("stays on the screen with a fixed failure text, starts nothing, and saves on a second try, when the save fails", async () => {
    let fail = true;
    const view = firstStart({ saveSetup: vi.fn(async () => { if (fail) throw new Error("Config is locked: /Users/someone/.jarbas/config.json"); }) });
    await setupLive(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-3)).toBe(" The setup could not be saved: the config file could not be used."); });
    expect(view.frame()).not.toContain("/Users/someone");
    expect(onSetup(view)).toBe(true);
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.versions.probe).not.toHaveBeenCalled();
    fail = false;
    // Active again once the failure shows. `k` is the marker (it clamps at the top, so it is safe to repeat): then Enter is written once, for the retry.
    await pressUntil(view.stdin, "k", () => { expect(option(view, "Claude Code")).toContain("> "); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
    expect(view.frame()).not.toContain("could not be saved");
  });
});

describe("App, Settings on Home", () => {
  const SAVED = { setup: { clis: ["codex"], features: ["sync"] } as SetupChoice, installed: new Set<Provider>(["claude-code", "codex", "opencode"]) };

  async function openSettings(props: Parameters<typeof drawApp>[0] = {}) {
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup, ...props });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    return { ...view, saveSetup };
  }

  it("opens the same screen on 4 (and on Enter on the fourth area), with the saved choice checked and the title Settings, and starts nothing by opening", async () => {
    const view = await openSettings();
    expect(view.lines()[0]).toBe(" Settings");
    expect(option(view, "Claude Code")).toBe(" > [ ] Claude Code");
    expect(option(view, "Codex")).toBe("   [x] Codex");
    expect(option(view, "Sync sessions")).toBe("   [x] Sync sessions");
    expect(view.lines().at(-1)).toContain("esc back");
    expect(view.versions.probe).toHaveBeenCalledOnce();
    expect(view.mcp.probe).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("leaves on Escape without saving, and shows the saved choice again next time, whatever was toggled", async () => {
    const view = await openSettings();
    await setupLive(view);
    await press(view.stdin, " "); // Read skills on, not saved.
    await vi.waitFor(() => { expect(option(view, "Read skills")).toContain("[x]"); });
    await pressUntil(view.stdin, KITTY.escape, () => { expect(onHome(view)).toBe(true); });
    expect(view.saveSetup).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    expect(option(view, "Read skills")).toContain("[ ]");
  });

  it("saves on Enter, goes back to Home, and refreshes it under the new choices: the checks start again from `checking` and the sync obeys the mode", async () => {
    const view = await openSettings();
    await press(view.stdin, " "); // Claude Code on.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.saveSetup).toHaveBeenCalledExactlyOnceWith({ clis: ["claude-code", "codex"], features: ["sync"] }); });
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledExactlyOnceWith(false); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); });
    // The saved choice is the new one, for the next time Settings opens.
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(option(view, "Claude Code")).toBe(" > [x] Claude Code"); });
  });

  it("does nothing on q in Settings opened from Home: Jarbas quits only on Home, so the screen stays as it was and Escape still goes back", async () => {
    const view = await openSettings();
    await setupLive(view);
    const before = view.frame();
    await press(view.stdin, "q");
    expect(view.frame()).toBe(before);
    await pressUntil(view.stdin, KITTY.escape, () => { expect(onHome(view)).toBe(true); }); // Taking the Escape is the positive marker that the `q` did not quit.
    expect(view.running()).toBe(true);
    expect(view.saveSetup).not.toHaveBeenCalled();
  });
});
