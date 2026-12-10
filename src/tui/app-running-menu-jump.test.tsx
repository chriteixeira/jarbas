import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { STATUS } from "./app.js";
import { JUMP_LABEL } from "./screens/sessions/open-targets.js";
import { CTRL_C, ENTER, press } from "../../test/tui-fixtures.js";
import { runningOf } from "../../test/home-app-fixtures.js";
import { QUESTION, markedList, spinning, statusLine } from "../../test/running-open-fixtures.js";

afterEach(() => { cleanup(); });

type MarkedView = Awaited<ReturnType<typeof markedList>>;

/** `o` on the selected, marked Alpha: the menu is open with the jump row. */
async function openJumpMenu(view: MarkedView): Promise<void> {
  await press(view.stdin, "o");
  await vi.waitFor(() => { expect(view.frame()).toContain(JUMP_LABEL); });
}

/** The jump row confirmed: the fresh read (run 2) is in flight, with the reading status and its spinner. */
async function pickJump(view: MarkedView): Promise<void> {
  await openJumpMenu(view);
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
  await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.reading)); });
}

/** The read answers that Alpha still runs, and the jump is started. */
async function stillRunning(view: MarkedView): Promise<void> {
  view.running.answer(2, [runningOf(view.alpha, "busy")]);
  await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
}

/** Turns the event loop a fixed number of times: for what must NOT happen. */
async function settleLoop(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
}

describe("App, the o menu's jump row", () => {
  it("draws the row first and selected for a session with a running mark, above the usual rows", async () => {
    const view = await markedList();
    await openJumpMenu(view);
    const rows = view.lines().filter((line) => /^│ [> ] \d /.test(line));
    expect(rows.length).toBeGreaterThanOrEqual(7);
    expect(rows[0]).toMatch(new RegExp(`^│ > 1 ${JUMP_LABEL} +│$`));
    expect(rows[1]).toMatch(/^│ {3}2 Here, return to Jarbas after +│$/);
    expect(rows[2]).toMatch(/^│ {3}3 Here, quit Jarbas after +ctrl\+enter │$/);
  });

  it.each([
    ["Show running sessions is off", { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills"] }],
  ] as const)("draws the usual menu, with no extra row, when no mark is shown (%s)", async (_name, choice) => {
    const view = await markedList({ setup: { clis: [...choice.clis], features: [...choice.features] } });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.frame()).not.toContain(JUMP_LABEL);
    const rows = view.lines().filter((line) => /^│ [> ] \d /.test(line));
    expect(rows[0]).toMatch(/^│ > 1 Here, return to Jarbas after +│$/);
    expect(rows[1]).toMatch(/^│ {3}2 Here, quit Jarbas after +ctrl\+enter │$/);
  });

  it("is only for a session that has a mark: the unmarked row of the same list gets the usual menu", async () => {
    const view = await markedList();
    const alphaFirst = view.lines().findIndex((line) => line.includes("Alpha")) < view.lines().findIndex((line) => line.includes("Beta"));
    await press(view.stdin, alphaFirst ? "j" : "k");
    await vi.waitFor(() => { expect(view.lines().find((line) => line.startsWith("│ ❯ "))).toContain("Beta"); });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(view.frame()).not.toContain(JUMP_LABEL);
  });

  it("reads once more, then switches: the fixed status, no copy, no question, and the menu is closed", async () => {
    const view = await markedList();
    await pickJump(view);
    expect(view.frame()).not.toContain("Open in");
    await stillRunning(view);
    expect(view.held.calls[0]?.pid).toBe(4242);
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.frame()).not.toContain("4242");
  });

  it("says so with one fixed text when the switch fails", async () => {
    const view = await markedList();
    await pickJump(view);
    await stillRunning(view);
    view.held.settle("failed");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switchFailed); });
    expect(view.open).not.toHaveBeenCalled();
  });

  it.each([
    ["the jump cannot reach the terminal", true],
    ["no jump is passed at all", false],
  ])("says it cannot switch, asks nothing, and opens nothing when %s", async (_name, withJump) => {
    const view = await markedList(withJump ? {} : { jump: undefined });
    await pickJump(view);
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    if (withJump) {
      await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
      view.held.settle("unreachable");
    }
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.cannotSwitch); });
    expect(statusLine(view)).toBe("Jarbas cannot switch to the terminal where it runs.");
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.frame()).toContain("╭─ Details"); // The list stays; no dialog took its place.
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
  });

  it("says the session is no longer running when the fresh read no longer has it, and starts no jump and no open", async () => {
    const view = await markedList();
    await pickJump(view);
    view.running.answer(2, []);
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.notRunning); });
    expect(STATUS.notRunning).toBe("This session is no longer running.");
    await settleLoop();
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("says the same when the fresh read fails", async () => {
    const view = await markedList();
    await pickJump(view);
    view.running.fail(2);
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.notRunning); });
    await settleLoop();
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("starts one read and one jump for two Enter in the same tick", async () => {
    const view = await markedList();
    await openJumpMenu(view);
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
    await stillRunning(view);
    view.held.settle("switched");
    await vi.waitFor(() => { expect(statusLine(view)).toBe(STATUS.switched); });
    expect(view.running.read).toHaveBeenCalledTimes(3);
    expect(view.held.jump).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
  });

  it("opens a copy without asking, and reads nothing, from the rows after the jump row", async () => {
    const view = await markedList();
    await openJumpMenu(view);
    await press(view.stdin, "j", ENTER); // The row after the jump row: here.
    await vi.waitFor(() => { expect(view.open).toHaveBeenCalledOnce(); });
    expect(view.open.mock.calls[0]?.[0]).toBe(view.alpha);
    expect(view.running.read).toHaveBeenCalledTimes(2);
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(QUESTION);
  });

  it("closes without a read or a jump on Escape or o", async () => {
    const view = await markedList();
    await openJumpMenu(view);
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).not.toContain(JUMP_LABEL); });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain(JUMP_LABEL); });
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.frame()).not.toContain(JUMP_LABEL); });
    expect(view.running.read).toHaveBeenCalledTimes(2);
    expect(view.held.jump).not.toHaveBeenCalled();
  });

  it("aborts the fresh read on quit, and nothing jumps, opens, or shows after it", async () => {
    const view = await markedList();
    await pickJump(view);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.running.signal(2)?.aborted).toBe(true); });
    view.running.answer(2, [runningOf(view.alpha, "busy")]);
    await settleLoop();
    expect(view.held.jump).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain(STATUS.notRunning);
  });

  it("aborts the jump on quit, and shows no status and opens nothing after it", async () => {
    const view = await markedList();
    await pickJump(view);
    await stillRunning(view);
    expect(view.held.calls[0]?.signal.aborted).toBe(false);
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(view.held.calls[0]?.signal.aborted).toBe(true); });
    view.held.settle("unreachable");
    await settleLoop();
    expect(view.frame()).not.toContain(STATUS.cannotSwitch);
    expect(view.frame()).not.toContain(QUESTION);
    expect(view.open).not.toHaveBeenCalled();
  });
});
