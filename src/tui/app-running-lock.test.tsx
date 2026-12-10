import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { STATUS } from "./app.js";
import type { TuiData } from "./app.js";
import { press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, fakeRunning, here, listLive, selectedRow } from "../../test/home-app-fixtures.js";
import { SPINNER_FRAMES } from "./hooks/use-spinner.js";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];
/** A busy line with any frame of the spinner before `text`. */
const spinning = (text: string): RegExp => new RegExp(`^ [${SPINNER_FRAMES.join("")}] ${text.replaceAll(".", "\\.")}$`);
const HOME_HINTS = " enter open · r sync · ? details · ↑↓ jk move · q quit";
const HOME_HINTS_NO_R = " enter open · ? details · ↑↓ jk move · q quit";
/** The selected area on Home, without the border. */
const homeSelected = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│ ❯ ")) ?? "";
/** Opens the Sessions list from Home. Not `enterArea`: the spinner changes Home's frame by itself. `1` does nothing in the list. */
const openSessions = async (view: { stdin: { write: (data: string) => void }; frame: () => string }): Promise<void> => {
  await pressUntil(view.stdin, "1", () => { expect(view.frame()).toContain("─ Sessions "); });
};
/** A reload the test ends with `finish`. */
function heldReload(entries: ReturnType<typeof here>[]) {
  let finish: () => void = () => undefined;
  const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = () => { resolve({ entries, notices: [] }); }; }));
  return { reload, finish: () => { finish(); } };
}

describe("App, r while the running read is in flight", () => {
  it("says on Home's sync line that the read runs, with a spinner, leaves r out of the hints, and ignores r; r works again after the read answers", async () => {
    const running = fakeRunning();
    const view = drawApp({ entries: TWO(), running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    expect(view.lines()[10]).toMatch(spinning(STATUS.reading));
    expect(view.lines().at(-1)).toBe(HOME_HINTS_NO_R);
    await press(view.stdin, "r", "j"); // `j` is the positive marker: it moves the selection, so `r` before it was handled.
    await vi.waitFor(() => { expect(homeSelected(view)).toContain("2 · MCP servers"); });
    expect(view.reload).not.toHaveBeenCalled();
    expect(running.read).toHaveBeenCalledOnce();
    running.answer(0, []);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(HOME_HINTS); });
    expect(view.lines()[10]).toBe(" Sync: nothing to sync"); // The line as it was, in its place.
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
  });

  it("works again after a read that fails, and the status just goes away", async () => {
    const running = fakeRunning();
    const view = drawApp({ entries: TWO(), running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    running.fail(0);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(HOME_HINTS); });
    expect(view.frame()).not.toContain(STATUS.reading);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
  });

  it("starts one sync and one read for two r in the same tick, and shows the sync's text, with the spinner, while both run", async () => {
    const running = fakeRunning();
    const held = heldReload(TWO());
    const view = drawApp({ entries: TWO(), running: running.read, reload: held.reload });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, []);
    await view.homeLive();
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(HOME_HINTS); });
    view.stdin.write("r");
    view.stdin.write("r");
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    expect(view.lines()[10]).toMatch(spinning("Sync: running"));
    expect(held.reload).toHaveBeenCalledOnce();
    held.finish();
    await vi.waitFor(() => { expect(view.lines()[10]).toMatch(spinning(STATUS.reading)); }); // The sync has ended, the read has not.
    await press(view.stdin, "r", "j");
    await vi.waitFor(() => { expect(homeSelected(view)).toContain("2 · MCP servers"); });
    expect(held.reload).toHaveBeenCalledOnce();
    running.answer(1, []);
    await vi.waitFor(() => { expect(view.lines()[10]).toBe(" Sync: nothing to sync"); });
  });

  it("in the list: says the read runs on the status line, with a spinner, leaves r out of the hints, and ignores r; r works again after the read", async () => {
    const running = fakeRunning();
    const held = heldReload(TWO());
    const view = drawApp({ entries: TWO(), running: running.read, reload: held.reload, width: 100 });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    await openSessions(view);
    await listLive(view);
    expect(running.read).toHaveBeenCalledOnce(); // The read in flight serves the list.
    expect(view.lines()).toContainEqual(expect.stringMatching(spinning(STATUS.reading)));
    expect(view.lines().at(-1)).not.toContain("r sync");
    const before = selectedRow(view);
    await press(view.stdin, "r", before.includes("Beta") ? "k" : "j");
    await vi.waitFor(() => { expect(selectedRow(view)).not.toBe(before); });
    expect(held.reload).not.toHaveBeenCalled();
    expect(running.read).toHaveBeenCalledOnce();
    running.answer(0, []);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("r sync"); });
    expect(view.frame()).not.toContain(STATUS.reading);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(held.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    expect(view.lines()).toContainEqual(expect.stringMatching(spinning(STATUS.syncing))); // Both run: the sync's text.
    expect(view.frame()).not.toContain(STATUS.reading);
    held.finish();
    await vi.waitFor(() => { expect(view.lines()).toContainEqual(expect.stringMatching(spinning(STATUS.reading))); }); // The sync has ended, the read has not.
  });

  it("clears the spinner's interval when the read ends and when the app goes away", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const running = fakeRunning();
    const view = drawApp({ entries: TWO(), running: running.read });
    await vi.waitFor(() => { expect(view.lines()[10]).toMatch(spinning(STATUS.reading)); });
    expect(vi.getTimerCount()).toBe(1);
    running.answer(0, []);
    await vi.waitFor(() => { expect(view.lines()[10]).toBe(" Sync: nothing to sync"); });
    expect(vi.getTimerCount()).toBe(0);
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    await vi.waitFor(() => { expect(vi.getTimerCount()).toBe(1); });
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
