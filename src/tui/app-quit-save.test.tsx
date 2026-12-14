import { afterEach, describe, expect, it, vi } from "vitest";
import type { SetupChoice } from "../config/setup.js";
import type { TuiData, TuiProps } from "./app.js";
import { App } from "./app.js";
import { CTRL_C, ENTER, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, cleanupUntilExit, enterArea, entry, press, renderUntilExit } from "../../test/tui-fixtures.js";
import { NO_TERMINALS } from "../../test/terminal-fixtures.js";

afterEach(() => { cleanupUntilExit(); });

const items = [entry({ title: "Alpha" })];

/** The app on Home with a saved setup, then Settings (`4`) opened with the real key, ready for Enter to save. */
async function startOnSettings(saveSetup: TuiProps["saveSetup"], reload: TuiProps["reload"]) {
  const tree = (
    <App
      {...SAVED_SETUP} saveSetup={saveSetup} entries={items} notices={[]} reload={reload} open={async () => ""} prepare={async () => ({ refusal: "x" })}
      terminals={NO_TERMINALS} {...NO_PROBES}
      height={30} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE} quitWaitMs={5000}
    />
  );
  const view = renderUntilExit(tree);
  await enterArea(view, tree, "4");
  await vi.waitFor(() => { expect(view.frame().split("\n")[0]).toBe(" Settings"); });
  const events: string[] = [];
  void view.waitUntilExit().then(() => { events.push("exited"); });
  return { view, events };
}

describe("App quit while a Setup save is running", () => {
  it("waits for the refresh that follows the save before exiting", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const { view, events } = await startOnSettings(async () => undefined, reload);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C);
    expect(events).toEqual([]);
    events.push("reload finished");
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => { expect(events).toEqual(["reload finished", "exited"]); });
  });

  it("waits for the write of the save itself, and then starts no refresh", async () => {
    let written: () => void = () => undefined;
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(() => new Promise<void>((resolve) => { written = resolve; }));
    const reload = vi.fn(async (): Promise<TuiData> => ({ entries: items, notices: [] }));
    const { view, events } = await startOnSettings(saveSetup, reload);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(saveSetup).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C);
    expect(events).toEqual([]);
    events.push("write finished");
    written();
    await vi.waitFor(() => { expect(events).toEqual(["write finished", "exited"]); });
    expect(reload).not.toHaveBeenCalled();
  });
});
