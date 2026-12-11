import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { STATUS } from "./app.js";
import { ENTER, KITTY, press } from "../../test/tui-fixtures.js";
import { listLive, runningOf } from "../../test/home-app-fixtures.js";
import { QUESTION, enterAndConfirmRunning, markedList, statusLine } from "../../test/running-open-fixtures.js";

afterEach(() => { cleanup(); });

describe("App, Enter on a running session", () => {
  it("reads once more, then switches to it where Jarbas can reach it: the fixed status, no second copy, and Jarbas stays on the list", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    expect(view.held.calls[0]?.pid).toBe(4242);
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.frame()).toContain("╭─ Details");
    expect(view.frame()).not.toContain("4242");
  });

  it("says so with one fixed text when the switch fails", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    view.held.settle("failed");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switchFailed); });
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
  });

  it("asks first where it cannot switch, with No selected; Yes (y) opens it as before", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    view.held.settle("unreachable");
    await vi.waitFor(() => { expect(view.frame()).toContain(QUESTION); });
    expect(view.frame()).not.toContain("╭─ Details"); // The list is hidden under the question.
    expect(view.lines().find((line) => line.includes("Yes"))).toMatch(/Yes\s+❯ No/);
    expect(view.open).not.toHaveBeenCalled();
    view.rerender(view.tree); // Runs the question's pending effects, so its key subscription is in place before `y`.
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.open.mock.calls[0]?.[0]).toBe(view.alpha);
    await vi.waitFor(() => { expect(statusLine(view)).toBe("opened"); });
    expect(view.frame()).not.toContain(QUESTION);
  });

  it("asks first without a jump at all (none passed)", async () => {
    const view = await markedList({ jump: undefined });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await vi.waitFor(() => { expect(view.frame()).toContain(QUESTION); });
  });

  it.each([["Enter on No, the option selected", ENTER], ["n", "n"], ["Escape", KITTY.escape]])("does nothing on %s: the list is back and nothing opens", async (_name, key) => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    view.held.settle("unreachable");
    await vi.waitFor(() => { expect(view.frame()).toContain(QUESTION); });
    view.rerender(view.tree); // The question takes keys only once its effects ran; Enter and `n` are not keys to repeat.
    await press(view.stdin, key);
    await vi.waitFor(() => { expect(view.frame()).toContain("╭─ Details"); });
    expect(view.frame()).not.toContain(QUESTION);
    await listLive(view); // Positive marker: the list takes keys again.
    expect(view.open).not.toHaveBeenCalled();
  });

  it("opens as before, with no question and no jump, when the fresh read says it no longer runs", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    view.running.answer(2, []);
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("Alpha"))).not.toContain("[busy]"); }); // The answer replaced the marks.
  });

  it("opens as before when the fresh read fails", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    view.running.fail(2);
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.held.jump).not.toHaveBeenCalled();
  });

  it("opens a session that does not run as before: no read, no jump", async () => {
    const view = await markedList();
    await listLive(view); // To Beta.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.open.mock.calls[0]?.[0]).toBe(view.beta);
    expect(view.running.read).toHaveBeenCalledTimes(2);
    expect(view.held.jump).not.toHaveBeenCalled();
  });
});
