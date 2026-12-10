import { expect, vi } from "vitest";
import type { JumpOutcome, RunningJump } from "../src/launch/jump.js";
import type { TuiProps } from "../src/tui/app.js";
import { STATUS } from "../src/tui/app.js";
import { SPINNER_FRAMES } from "../src/tui/hooks/use-spinner.js";
import { ALREADY_RUNNING_TEXT } from "../src/tui/screens/sessions/running-texts.js";
import { ENTER, enterArea, press, pressUntil } from "./tui-fixtures.js";
import { drawApp, fakeRunning, here, listLive, runningOf, selectedRow } from "./home-app-fixtures.js";

/** A busy line with any frame of the spinner before `text`. */
export const spinning = (text: string): RegExp => new RegExp(`^ [${SPINNER_FRAMES.join("")}] ${text.replaceAll(".", "\\.")}$`);
/** The question Enter asks on a running session Jarbas cannot switch to. */
export const QUESTION = ALREADY_RUNNING_TEXT.question;

/** A jump the test settles: `settle(outcome)` answers the last call. Every call's signal is kept. */
function heldJump() {
  const calls: { pid: number; signal: AbortSignal; resolve: (outcome: JumpOutcome) => void }[] = [];
  const jump = vi.fn<RunningJump>((pid, signal) => new Promise((resolve) => { calls.push({ pid, signal, resolve }); }));
  return { jump, calls, settle: (outcome: JumpOutcome): void => { calls.at(-1)?.resolve(outcome); } };
}

/**
 * The list with Alpha marked `[busy]` (when the setup shows marks) and selected, ready for keys: the start read and the read of opening Sessions have
 * answered (runs 0 and 1). The next running read is run 2, the fresh read before a decision. The jump is held until the test settles it.
 */
export async function markedList(props: Partial<TuiProps> = {}) {
  const alpha = here("Alpha");
  const beta = here("Beta");
  const running = fakeRunning();
  const held = heldJump();
  const view = drawApp({ entries: [alpha, beta], running: running.read, jump: held.jump, width: 100, ...props });
  await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
  running.answer(0, [runningOf(alpha, "busy")]);
  await view.homeLive();
  await enterArea(view, view.tree);
  await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
  running.answer(1, [runningOf(alpha, "busy")]);
  await listLive(view);
  const alphaFirst = view.lines().findIndex((line) => line.includes("Alpha")) < view.lines().findIndex((line) => line.includes("Beta"));
  await pressUntil(view.stdin, alphaFirst ? "k" : "j", () => { expect(selectedRow(view)).toContain("Alpha"); });
  return { ...view, alpha, beta, running, held };
}

/** The status line of the list: the one above the key hints. */
export const statusLine = (view: { lines: () => string[] }): string => view.lines().at(-2) ?? "";

/** `key` (Enter by default) on Alpha, the fresh read in flight (run 2) with its status and spinner, then the read answers that Alpha still runs. */
export async function enterAndConfirmRunning(view: Awaited<ReturnType<typeof markedList>>, key: string = ENTER): Promise<void> {
  await press(view.stdin, key);
  await vi.waitFor(() => { expect(view.running.read).toHaveBeenCalledTimes(3); });
  await vi.waitFor(() => { expect(statusLine(view)).toMatch(spinning(STATUS.reading)); });
  view.running.answer(2, [runningOf(view.alpha, "busy")]);
  await vi.waitFor(() => { expect(view.held.jump).toHaveBeenCalledOnce(); });
}
