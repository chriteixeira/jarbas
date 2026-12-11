import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { STATUS } from "./app.js";
import { JUMP_LABEL } from "./screens/sessions/open-targets.js";
import { ENTER, ESCAPE, KITTY, press, pressUntil, settleLoop, spinning } from "../../test/tui-fixtures.js";
import { listLive, onHome, runningOf, selectedRow } from "../../test/home-app-fixtures.js";
import { QUESTION, enterAndConfirmRunning, markedList, statusLine } from "../../test/running-open-fixtures.js";

afterEach(() => { cleanup(); });

type MarkedView = Awaited<ReturnType<typeof markedList>>;

/** Escape (the shell's key, always subscribed), then the list is back with the fixed status and its own hints. */
async function cancel(view: MarkedView, key: string = ESCAPE): Promise<void> {
  await press(view.stdin, key);
  await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.cancelled); });
  await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("enter open"); });
}

/** Alpha selected again, with the list taking keys: `listLive` moves to Beta, then back. */
async function backToAlpha(view: MarkedView): Promise<void> {
  await listLive(view);
  await pressUntil(view.stdin, selectedRow(view).includes("Beta") ? "k" : "j", () => { expect(selectedRow(view)).toContain("Alpha"); });
}

describe("App, Escape while it looks for a running session", () => {
  it("says it looks, with the spinner, and lists only esc cancel while it does", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    expect(view.lines().at(-1)).toBe(" esc cancel");
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
    expect(statusLine(view)).toMatch(spinning(STATUS.looking)); // The same words while the jump looks in tmux or iTerm2: no read runs then.
    expect(view.lines().at(-1)).toBe(" esc cancel");
  });

  it("cancels during the read: the read is aborted, the list is back, and a late answer neither jumps, asks, nor opens", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    await cancel(view);
    expect(view.running.signal(2)?.aborted).toBe(true);
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await settleLoop();
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
    expect(statusLine(view)).toBe(STATUS.cancelled);
    await listLive(view); // The list takes keys again.
  });

  it.each(["unreachable", "switched"] as const)("cancels during the jump: its signal is aborted, and a late %s asks nothing, says nothing, and opens nothing", async (outcome) => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    expect(view.held.calls[0]?.signal.aborted).toBe(false);
    await cancel(view);
    expect(view.held.calls[0]?.signal.aborted).toBe(true);
    view.held.settle(outcome);
    await settleLoop();
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.open).not.toHaveBeenCalled();
    expect(statusLine(view)).toBe(STATUS.cancelled);
  });

  it("stays on the list for an Escape in the same tick as Enter: it cancels, and the list does not also take it as Home", async () => {
    const view = await markedList();
    view.stdin.write(ENTER);
    view.stdin.write(KITTY.escape); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.cancelled); });
    await listLive(view); // Positive marker: the list takes keys, so the Escape was handled long before.
    expect(onHome(view)).toBe(false);
    expect(view.running.read).toHaveBeenCalledTimes(2); // The fresh read was aborted before its turn came, so it never started.
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("decides again on the next Enter, and the cancelled jump that ends late changes nothing of the new decision", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    await cancel(view);
    const late = view.held.calls[0];
    await backToAlpha(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(4); });
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    late?.resolve("unreachable"); // The old jump answers while the new decision reads.
    await settleLoop();
    expect(statusLine(view)).toMatch(spinning(STATUS.looking));
    expect(view.frame()).not.toContain(QUESTION);
    view.running.answer(3, [runningOf(view.alpha, "busy")]);
    await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledTimes(2); });
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.open).not.toHaveBeenCalled();
  });

  it("cancels the menu's jump row the same way: no status of the jump after it", async () => {
    const view = await markedList();
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain(JUMP_LABEL); });
    view.rerender(view.tree); // The menu takes keys only once its effects ran.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    expect(view.lines().at(-1)).toBe(" esc cancel");
    await cancel(view);
    view.running.answer(2, []);
    await settleLoop();
    expect(statusLine(view)).toBe(STATUS.cancelled); // Not "no longer running".
    expect(view.held.jump).not.toHaveBeenCalled();
  });
});
