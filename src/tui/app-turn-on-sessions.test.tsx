import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { SetupChoice } from "../config/setup.js";
import type { TuiData } from "./app.js";
import { App } from "./app.js";
import type { McpResult } from "../inventory/mcp/mcp-read.js";
import { CTRL_C, ENTER, ESCAPE, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, cleanupUntilExit, enterArea, press, pressUntil, renderUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, drawSessions, here, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { CLIS, PAGES, openPrompt, pendingSave, promptShown } from "../../test/turn-on-fixtures.js";
import type { Page } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App, turning on Sessions", () => {
  const page = PAGES[2] as Page;

  it("saves the exact choice once, then syncs as `r` does (explicit, no version check) and shows the list when it ends, with no jump to Home", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = await openPrompt(page, { reload, syncOnStart: false });
    expect(reload).not.toHaveBeenCalled();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("Syncing..."); });
    expect(view.saveSetup).toHaveBeenCalledExactlyOnceWith(page.turnedOn); // One argument: Sync on start (off here) is not saved, so the sync mode is left as it is.
    expect(reload).toHaveBeenCalledExactlyOnceWith(true);
    expect(view.frame()).not.toContain(page.heading);
    expect(view.lines()[0]).toContain("Sessions"); // The list: its box, not Home.
    finish({ entries: [here("Alpha")], notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("Alpha"); });
    expect(view.frame()).toContain("Sync finished.");
    expect(onHome(view)).toBe(false);
    expect(view.versions.probe).toHaveBeenCalledOnce();
    expect(view.saveSetup).toHaveBeenCalledOnce();
  });

  it("shows the list at once, with no prompt, when sessions are stored, even with sync off or no CLI checked, and Enter opens the selected one", async () => {
    for (const off of [page.off, { clis: [], features: [] }]) {
      const view = await drawSessions({ setup: off, entries: [here("Alpha")] });
      await vi.waitFor(() => { expect(view.frame()).toContain("Alpha"); });
      expect(view.frame()).not.toContain(page.heading);
      expect(view.frame()).not.toContain("No CLI is checked.");
      await press(view.stdin, ENTER);
      await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
      cleanup();
    }
  });

  it("shows the prompt when every stored session is missing, because the list would have nothing to show", async () => {
    const view = await drawSessions({ setup: page.off, entries: [here("Gone", { missing: true })] });
    await vi.waitFor(() => { expect(promptShown(page, view)).toBe(true); });
    expect(view.frame()).not.toContain("Gone");
  });

  it("keeps the list's own state while the prompt covers it: the archived toggle set before survives the prompt", async () => {
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: [], notices: [] }));
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => undefined);
    const view = drawApp({ setup: { clis: CLIS, features: ["sync"] }, saveSetup, reload, entries: [here("Alpha")] });
    await view.homeLive();
    await enterArea(view, view.tree);
    await press(view.stdin, "a"); // Archived sessions shown: a state of the list.
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("archived shown"); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await press(view.stdin, "r"); // The sync finds no session any more: the catalog is empty.
    await vi.waitFor(() => { expect(view.frame()).toContain("Sessions (0)"); });
    await enterArea(view, view.tree, "4"); // Home takes the key once the sync has ended.
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view); // The focus is on the last option, Check for updates.
    await press(view.stdin, "k", "k", "k", "k", "k", " "); // Read sessions off.
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Read sessions"))).toContain("[ ]"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(saveSetup).toHaveBeenCalledExactlyOnceWith({ clis: CLIS, features: [] }, true, false); });
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(promptShown(page, view)).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(saveSetup).toHaveBeenLastCalledWith({ clis: CLIS, features: ["sync"] }); }); // No second argument: the sync mode is not touched.
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("archived shown"); });
    expect(view.frame()).toContain("No sessions");
  });
});

describe("App, Ctrl+C while a turn-on save is writing", () => {
  it("waits for the write, then quits, and starts nothing after it", async () => {
    const save = pendingSave();
    const mcp = vi.fn(async (): Promise<McpResult> => ({ state: "not-checked" }));
    const tree = (
      <App
        {...SAVED_SETUP} setup={PAGES[0]?.off} saveSetup={save.saveSetup} entries={[]} notices={[]} reload={async () => ({ entries: [], notices: [] })} open={async () => ""} prepare={async () => ({ refusal: "x" })}
        tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""} iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""}
        {...NO_PROBES} mcp={mcp} height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE}
      />
    );
    const view = renderUntilExit(tree);
    await enterArea(view, tree, "2");
    await vi.waitFor(() => { expect(view.frame()).toContain("Reading MCP servers is off"); });
    const events: string[] = [];
    void view.waitUntilExit().then(() => { events.push("exited"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("ctrl+c quit"); });
    await press(view.stdin, CTRL_C);
    expect(events).toEqual([]);
    events.push("save finished");
    save.done();
    await vi.waitFor(() => { expect(events).toEqual(["save finished", "exited"]); });
    expect(mcp).toHaveBeenCalledOnce(); // The read of the opening only: nothing started after the quit.
  });
});
