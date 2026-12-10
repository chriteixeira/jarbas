import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { StatusLine } from "./status-line.js";
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS } from "../hooks/use-spinner.js";
import { cellWidth } from "../../text.js";

// Only the interval is faked: Ink's own timeouts stay real, and the count below is the spinner's intervals alone.
beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const BUSY = { text: "Reading MCP servers and skills...", busy: true };
const FAILED = { text: "The account and usage limits could not be read.", busy: false };

describe("StatusLine", () => {
  it("turns the spinner while something runs, one frame per interval, back to the first after the last", async () => {
    const view = render(<StatusLine status={BUSY} width={80} />);
    expect(view.lastFrame()).toBe(` ${SPINNER_FRAMES[0]} Reading MCP servers and skills...`);
    await vi.advanceTimersByTimeAsync(SPINNER_INTERVAL_MS);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(` ${SPINNER_FRAMES[1]} Reading MCP servers and skills...`); });
    await vi.advanceTimersByTimeAsync(SPINNER_INTERVAL_MS * (SPINNER_FRAMES.length - 1));
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(` ${SPINNER_FRAMES[0]} Reading MCP servers and skills...`); });
  });

  it("holds one interval only while something runs: none for a blank line or a failure, cleared when it stops and when it unmounts", () => {
    const view = render(<StatusLine width={80} />);
    expect(view.lastFrame()).toBe(""); // A blank line.
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(<StatusLine status={BUSY} width={80} />);
    expect(vi.getTimerCount()).toBe(1);
    view.rerender(<StatusLine status={{ ...BUSY, text: "Checking the installation..." }} width={80} />);
    expect(vi.getTimerCount()).toBe(1); // Another text while busy keeps the one interval.
    view.rerender(<StatusLine status={FAILED} width={80} />);
    expect(view.lastFrame()).toBe(" The account and usage limits could not be read.");
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(<StatusLine status={BUSY} width={80} />);
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cuts the line to the width and never wraps it", () => {
    for (const width of [0, 1, 2, 3, 4, 20, 34, 35, 36, 80]) { // The glyph alone, then the text cut, then the busy line (36 cells with the indent) whole.
      for (const status of [BUSY, FAILED]) {
        const lines = (render(<StatusLine status={status} width={width} />).lastFrame() ?? "").split("\n");
        expect(lines.length, String(width)).toBe(1);
        expect(cellWidth(lines[0] ?? ""), String(width)).toBeLessThanOrEqual(Math.max(1, width));
        cleanup();
      }
    }
  });
});
