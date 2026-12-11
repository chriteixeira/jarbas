import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { tmuxAvailability } from "../launch/tmux.js";
import type { RunningJump } from "../launch/jump.js";
import { STATUS } from "./app.js";
import { CTRL_C, ENTER, KITTY, enterArea, press, pressUntil, spinning } from "../../test/tui-fixtures.js";
import { drawApp, fakeRunning, here, listLive, runningOf, selectedRow } from "../../test/home-app-fixtures.js";
import { QUESTION, enterAndConfirmRunning, markedList, statusLine } from "../../test/running-open-fixtures.js";

afterEach(() => { cleanup(); });

describe("App, Enter on a running session: keys, quit, and what stays as before", () => {
  it("starts one read and one jump for two Enter in the same tick", async () => {
    const view = await markedList();
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.running.read).toHaveBeenCalledTimes(3);
    expect(view.held.jump).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("starts no second read when a read is in flight: that one serves the decision", async () => {
    const alpha = here("Alpha");
    const running = fakeRunning();
    const jump = vi.fn<RunningJump>(async () => "switched");
    const view = drawApp({ entries: [alpha, here("Beta")], running: running.read, jump, width: 100 });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, [runningOf(alpha, "busy")]);
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); }); // Opening Sessions: run 1, left in flight.
    await listLive(view);
    const alphaFirst = view.lines().findIndex((line) => line.includes("Alpha")) < view.lines().findIndex((line) => line.includes("Beta"));
    await pressUntil(view.stdin, alphaFirst ? "k" : "j", () => { expect(selectedRow(view)).toContain("Alpha"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    expect(running.read).toHaveBeenCalledTimes(2);
    running.answer(1, [runningOf(alpha, "busy")]);
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(jump).toHaveBeenCalledOnce();
    expect(running.read).toHaveBeenCalledTimes(2);
  });

  it("holds the list's keys while it decides: o and j do nothing until the answer", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.looking)); });
    await press(view.stdin, "o", "j", "r");
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); }); // Positive marker: the keys above were handled long before.
    expect(view.frame()).not.toContain("Open in");
    expect(selectedRow(view)).toContain("Alpha");
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("aborts the fresh read on quit, and nothing jumps or opens after it", async () => {
    const view = await markedList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.running.signal(2)?.aborted).toBe(true); });
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("aborts the jump on quit, and shows nothing after it", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view);
    expect(view.held.calls[0]?.signal.aborted).toBe(false);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.held.calls[0]?.signal.aborted).toBe(true); });
    view.held.settle("unreachable");
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.open).not.toHaveBeenCalled();
  });

  it("leaves the other o menu rows as they were: no read, no jump, and they open another copy (the jump row has its own tests)", async () => {
    const view = await markedList();
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    view.rerender(view.tree); // The menu takes keys only once its effects ran.
    await press(view.stdin, "2"); // The row after the jump row: here.
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.running.read).toHaveBeenCalledTimes(2);
    expect(view.held.jump).not.toHaveBeenCalled();
  });

  it.each([
    ["Show running sessions is off", { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills"] }],
    ["Claude Code is not checked", { clis: ["codex", "opencode"], features: ["sync", "mcp", "skills", "running"] }],
  ] as const)("opens as before when %s: no mark, no read, no jump", async (_name, choice) => {
    const view = await markedList({ setup: { clis: [...choice.clis], features: [...choice.features] } });
    expect(view.frame()).not.toContain("[busy]");
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.running.read).toHaveBeenCalledTimes(2);
    expect(view.held.jump).not.toHaveBeenCalled();
  });

  it("checks Ctrl+Enter the same way: it switches and Jarbas stays", async () => {
    const view = await markedList();
    await enterAndConfirmRunning(view, KITTY.ctrlEnter);
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
  });

  it("checks Shift+Enter the same way: it switches and opens no new tab", async () => {
    const tmux = tmuxAvailability({ TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" }, { cli: "found", path: "/opt/jarbas-test/bin/tmux" });
    const view = await markedList({ tmux });
    await enterAndConfirmRunning(view, KITTY.shiftEnter);
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.openTmux).not.toHaveBeenCalled();
  });

});
