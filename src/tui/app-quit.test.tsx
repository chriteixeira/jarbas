import { afterEach, describe, expect, it, vi } from "vitest";
import { LISTER_TIMEOUT_MS } from "../discovery/sync.js";
import type { TuiData, TuiProps } from "./app.js";
import { App, QUIT_WAIT_MS } from "./app.js";
import { CTRL_C, GLOBAL_SCOPE, SAVED_SETUP, cleanupUntilExit, enterArea, entry, press, renderUntilExit } from "../../test/tui-fixtures.js";

afterEach(() => { cleanupUntilExit(); });

const items = [entry({ title: "Alpha" })];

async function start(reload: TuiProps["reload"], quitWaitMs?: number) {
  const tree = (
    <App
      {...SAVED_SETUP} entries={items} notices={[]} reload={reload} open={async () => ""} prepare={async () => ({ refusal: "x" })}
      tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""}
      iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""} versions={async () => undefined} mcp={async () => undefined} skills={async () => undefined}
      height={8} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} quitWaitMs={quitWaitMs}
    />
  );
  const view = renderUntilExit(tree);
  await enterArea(view, tree);
  const events: string[] = [];
  void view.waitUntilExit().then(() => { events.push("exited"); });
  return { view, events };
}

describe("App quit while a reload is writing", () => {
  it("waits for the reload to finish before exiting", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const { view, events } = await start(reload, 5000);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("Syncing..."); });
    await press(view.stdin, CTRL_C);
    expect(events).toEqual([]);
    events.push("reload finished");
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => { expect(events).toEqual(["reload finished", "exited"]); });
  });

  it("does not wait for ever: it exits after the wait even when the reload hangs", async () => {
    const reload = vi.fn(() => new Promise<TuiData>(() => undefined));
    const { view, events } = await start(reload, 60);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("Syncing..."); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(events).toEqual(["exited"]); });
  });

  it("exits at once on a second Ctrl+C while it is waiting", async () => {
    const reload = vi.fn(() => new Promise<TuiData>(() => undefined));
    const { view, events } = await start(reload, 60_000);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("Syncing..."); });
    await press(view.stdin, CTRL_C);
    expect(events).toEqual([]);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(events).toEqual(["exited"]); });
  });

  it("exits at once, as before, when no reload is running", async () => {
    const { view, events } = await start(async () => ({ entries: items, notices: [] }), 60_000);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(events).toEqual(["exited"]); });
  });

  it("exits at once after a reload that has already finished", async () => {
    const { view, events } = await start(async () => ({ entries: items, notices: [] }), 60_000);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("Sync finished."); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(events).toEqual(["exited"]); });
  });

  it("keeps the default wait at 6 seconds: longer than the listing budget, and still bounded", () => {
    expect(QUIT_WAIT_MS).toBe(6000);
    expect(QUIT_WAIT_MS).toBeGreaterThan(LISTER_TIMEOUT_MS);
    expect(QUIT_WAIT_MS).toBeLessThanOrEqual(10_000);
  });
});
