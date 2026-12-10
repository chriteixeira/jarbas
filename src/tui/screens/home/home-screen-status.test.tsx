import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ROWS, SYNC, draw } from "../../../../test/home-screen-fixtures.js";
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS } from "../../hooks/use-spinner.js";
import { HomeScreen } from "./home-screen.js";
import type { HomeScreenProps } from "./home-screen.js";

// Only the interval is faked: Ink's own timeouts stay real, and the count below is the spinner's intervals alone.
beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const READING = "Reading running sessions...";
/** The sync line at 80 by 24, under the Agents panel. */
const SYNC_ROW = 10;
const HINTS = " enter open · r sync · ? details · ↑↓ jk move · q quit";
const HINTS_NO_R = " enter open · ? details · ↑↓ jk move · q quit";

const tree = (props: Partial<HomeScreenProps> = {}) => (
  <HomeScreen rows={ROWS} sessionCount={15} sync={SYNC} height={24} width={80} timeZone="UTC" version="0.0.0" active onOpenArea={vi.fn()} onOpenAgent={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} {...props} />
);

describe("HomeScreen, the running read on the sync line", () => {
  it("says the read runs on the sync line, with a spinner, and leaves `r` out of the hints; every other line stays where it was", () => {
    const before = draw().lines();
    const reading = draw({ reading: READING, refreshing: true }).lines();
    expect(reading[SYNC_ROW]).toBe(` ${SPINNER_FRAMES[0]} ${READING}`);
    expect(before[SYNC_ROW]).toBe(" Sync: finished at 10:05");
    expect(reading.at(-1)).toBe(HINTS_NO_R);
    expect(before.at(-1)).toBe(HINTS);
    expect(reading).toHaveLength(before.length);
    expect(reading.filter((_line, index) => index !== SYNC_ROW && index !== reading.length - 1)).toEqual(before.filter((_line, index) => index !== SYNC_ROW && index !== before.length - 1));
  });

  it("turns the spinner while the read runs", async () => {
    const view = draw({ reading: READING, refreshing: true });
    await vi.advanceTimersByTimeAsync(SPINNER_INTERVAL_MS);
    await vi.waitFor(() => { expect(view.lines()[SYNC_ROW]).toBe(` ${SPINNER_FRAMES[1]} ${READING}`); });
  });

  it("shows the sync's own text, with the spinner, while both run", () => {
    expect(draw({ sync: { kind: "running" }, reading: READING }).lines()[SYNC_ROW]).toBe(` ${SPINNER_FRAMES[0]} Sync: running`);
  });

  it("holds one interval only while something runs: none for a sync that came to something, cleared when the read ends and on unmount", () => {
    const view = draw();
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(tree({ reading: READING, refreshing: true }));
    expect(vi.getTimerCount()).toBe(1);
    view.rerender(tree());
    expect(view.lines()[SYNC_ROW]).toBe(" Sync: finished at 10:05"); // As before the read: dim, no spinner.
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(tree({ sync: { kind: "running" } }));
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
