import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { LIST_NO_R, LIST_WITH_R, draw, redraw } from "../../../../test/session-list-fixtures.js";
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS } from "../../hooks/use-spinner.js";
import { press } from "../../../../test/tui-fixtures.js";

// Only the interval is faked: Ink's own timeouts stay real, and the count below is the spinner's intervals alone.
beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const READING = "Reading running sessions...";
const HEIGHT = 16;

describe("the Sessions list, what runs on the status line", () => {
  it("draws what runs with a spinner on the status line and leaves `r` out of the hints; every other line stays where it was", () => {
    // 95 columns: the hints with `r` take their short form, and without it the short form too, so only `r` differs.
    const before = draw({ height: HEIGHT, width: 95, status: "Sync finished." }).lines();
    cleanup();
    const reading = draw({ height: HEIGHT, width: 95, status: "Sync finished.", progress: READING, refreshing: true }).lines();
    const at = before.indexOf("Sync finished.");
    expect(at).toBeGreaterThan(0);
    expect(reading[at]).toBe(` ${SPINNER_FRAMES[0]} ${READING}`);
    expect(before.at(-1)).toBe(LIST_WITH_R);
    expect(reading.at(-1)).toBe(LIST_NO_R);
    expect(reading).toHaveLength(before.length);
    const others = (lines: string[]): string[] => lines.filter((_line, index) => index !== at && index !== lines.length - 1);
    expect(others(reading)).toEqual(others(before));
  });

  it("turns the spinner while it runs", async () => {
    const view = draw({ height: HEIGHT, progress: READING });
    expect(view.lines()).toContain(` ${SPINNER_FRAMES[0]} ${READING}`);
    await vi.advanceTimersByTimeAsync(SPINNER_INTERVAL_MS);
    await vi.waitFor(() => { expect(view.lines()).toContain(` ${SPINNER_FRAMES[1]} ${READING}`); });
  });

  it("shows the typed search in place of what runs while searching, as it does over a status", async () => {
    const view = draw({ height: HEIGHT, progress: READING });
    await press(view.stdin, "/", "x");
    await vi.waitFor(() => { expect(view.lines()).toContain("/x_"); });
    expect(view.frame()).not.toContain(READING);
  });

  it("holds one interval only while something runs: none for a status, cleared when it ends and on unmount", () => {
    const view = draw({ height: HEIGHT, status: "Sync finished." });
    expect(vi.getTimerCount()).toBe(0);
    redraw(view, { height: HEIGHT, status: "Sync finished.", progress: READING, refreshing: true });
    expect(vi.getTimerCount()).toBe(1);
    redraw(view, { height: HEIGHT, status: "Sync finished." });
    expect(view.lines()).toContain("Sync finished."); // As before: no spinner, no indent.
    expect(vi.getTimerCount()).toBe(0);
    redraw(view, { height: HEIGHT, progress: "Syncing...", active: false });
    expect(view.lines()).toContain(` ${SPINNER_FRAMES[0]} Syncing...`);
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
