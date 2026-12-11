import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { OpenSession } from "../launch/open.js";
import { App, STATUS } from "./app.js";
import { SPINNER_INTERVAL_MS } from "./hooks/use-spinner.js";
import { ENTER, FIRST_START, GLOBAL_SCOPE, NO_PROBES, SAVED_SETUP, cleanupUntilExit, enterArea, press, renderUntilExit, settleLoop, spinning } from "../../test/tui-fixtures.js";
import { NOT_ITERM, OUTSIDE } from "../../test/app-fixtures.js";
import { drawApp, here, onHome, setupLive } from "../../test/home-app-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); vi.useRealTimers(); });

describe("App, busy states", () => {
  it("shows the spinner with the save's text in place of the description, and only ctrl+c quit, while the Setup save writes", async () => {
    let finish: () => void = () => undefined;
    const saveSetup = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const view = drawApp({ ...FIRST_START, saveSetup, entries: [here("Alpha")] });
    await setupLive(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" ctrl+c quit"); });
    expect(view.lines().at(-2)).toMatch(spinning(STATUS.saving));
    finish();
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
  });

  it("draws nothing while the terminal is handed over to open a session here, though the open's spinner runs", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const drawn: number[] = [];
    let frames: () => number = () => 0;
    const open = vi.fn<OpenSession>(async (_entry, handoff) => {
      await gate;
      await handoff(async () => {
        const before = frames();
        vi.advanceTimersByTime(SPINNER_INTERVAL_MS * 5);
        await settleLoop();
        drawn.push(frames() - before);
      });
      return "opened";
    });
    const items = [here("Alpha"), here("Beta")];
    const tree = (
      <App
        {...SAVED_SETUP} {...NO_PROBES} entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={open} prepare={async () => ({ refusal: "x" })}
        tmux={OUTSIDE} openTmux={async () => ""} iterm={NOT_ITERM} openIterm={async () => ""} height={24} width={80} timeZone="UTC" home="/home/me" scope={GLOBAL_SCOPE}
      />
    );
    // Interactive, as the real screen: only then does Ink hand the terminal over and hold its frames.
    const view = renderUntilExit(tree, { interactive: true });
    frames = () => view.frames.length;
    await enterArea(view, tree);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame().split("\n").at(-2)).toMatch(spinning(STATUS.opening)); });
    const before = frames();
    vi.advanceTimersByTime(SPINNER_INTERVAL_MS * 5);
    await vi.waitFor(() => { expect(frames()).toBeGreaterThan(before); }); // Positive control: before the handoff the spinner draws.
    release();
    await vi.waitFor(() => { expect(drawn).toEqual([0]); });
    await vi.waitFor(() => { expect(view.frame()).toContain("opened"); });
  });
});
