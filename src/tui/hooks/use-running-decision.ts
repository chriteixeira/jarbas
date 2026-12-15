import { useRef } from "react";
import type { CatalogEntry } from "../../catalog/catalog.js";
import { allows, choiceSetup } from "../../config/setup.js";
import type { SetupChoice } from "../../config/setup.js";
import type { JumpOutcome, RunningJump } from "../../launch/jump.js";
import { runningPid } from "../lib/running.js";
import type { useBusy } from "./use-busy.js";
import { useLatest } from "./use-latest.js";
import type { useOpenFlow } from "./use-open-flow.js";
import type { useRunning } from "./use-running.js";

type OpenTarget = ReturnType<typeof useOpenFlow>["openTarget"];
/** Where a session opens: the ids `openTarget` takes (`OpenTargetId` lives in `screens/`, which a hook may not import). */
type OpenId = Parameters<OpenTarget>[0];

/** The texts the decision leaves on the status line. The menu's "cannot switch" text is the question's first line, so the app passes it in (`show.cannotSwitch`). */
export const RUNNING_DECISION_TEXTS = {
  cancelled: "Cancelled.",
  switched: "Switched to the running session.",
  switchFailed: "Cannot switch to the running session.",
  notRunning: "This session is no longer running.",
} as const;

/** An open that waits for the answer to "This session is already running. Open another copy?": the target it was asked for and the session. */
interface PendingOpen {
  id: OpenId;
  entry: CatalogEntry;
}

interface RunningDecisionArgs {
  /** The open a decision ends in (`useOpenFlow().openTarget`), and the switch to where the session runs (`TuiProps.jump`; absent: no place can be reached). */
  targets: { openTarget: OpenTarget; jump: RunningJump | undefined };
  /** The saved choice, which decides whether the marks are shown. */
  saved: { get: () => SetupChoice | undefined };
  /** True while the list is covered (the "Open in" menu, or another screen shown): Enter then does nothing. The question is the hook's own and is checked here. */
  list: { covered: () => boolean };
  /** What the decision holds and aborts: the shell's busy state, the running read, and the quit flag (set on quit, never cleared). */
  shell: {
    busy: Pick<ReturnType<typeof useBusy>, "begin" | "change" | "end" | "hide" | "release" | "isBusy">;
    running: Pick<ReturnType<typeof useRunning>, "getSessions" | "fresh" | "abort">;
    quitting: { readonly current: boolean };
  };
  /** Where the decision's one line goes, and the menu jump's text for a place Jarbas cannot reach (the question's first line, from `screens/`). */
  show: { setStatus: (text: string) => void; cannotSwitch: string };
}

/**
 * The decision on a session marked as running, for Enter, Ctrl+Enter, and Shift+Enter in the list (`openChecked`) and for the menu's jump row
 * (`jumpFromMenu`). It moves through three steps, one at a time:
 * - idle: `deciding` and the question are empty;
 * - looking: `deciding` holds the controller of the fresh read and the jump, the shell is busy with `looking`, and Escape cancels (`cancelDecision`);
 * - asking: the question holds the open it waits for (`confirm`), the shell is free, and the answer opens or does nothing (`answerRunning`).
 * A decision ends in an open (`openTarget`), a status, or nothing (cancel, quit).
 */
export function useRunningDecision({ targets, saved, list, shell, show }: RunningDecisionArgs) {
  const { openTarget, jump } = targets;
  const { busy, running, quitting } = shell;
  const { setStatus, cannotSwitch } = show;
  // The question asked before a second copy of a running session opens, while it is shown. The list is hidden under it. Key handlers read the getter.
  const [confirm, getConfirm, setConfirm] = useLatest<PendingOpen | undefined>(undefined);
  // The decision that runs for Enter on a running session, or for the menu's jump row (the fresh read, then the jump), if any: aborted on quit and on Escape (`cancelDecision`).
  const deciding = useRef<AbortController | undefined>(undefined);

  /** True when the saved choice shows the marks and `entry` has one. It reads the getters, so a key in the same tick sees what the last one left. */
  function markedRunning(entry: CatalogEntry): boolean {
    const choice = saved.get();
    return choice !== undefined && allows(choiceSetup(choice), "running", "claude-code") && runningPid(entry, running.getSessions()) !== undefined;
  }

  /**
   * Enter, Ctrl+Enter, and Shift+Enter in the list. A session without a running mark opens as it always did. One with a mark is decided first
   * (`decide`). The `o` menu never comes here: its rows open a copy without asking on purpose, and its jump row (only for a session with a mark) has its own flow (`jumpFromMenu`), which never asks.
   */
  function openChecked(id: OpenId, entry: CatalogEntry): void {
    if (list.covered() || getConfirm() !== undefined || busy.isBusy()) return;
    if (markedRunning(entry)) void decide(id, entry);
    else void openTarget(id, entry);
  }

  /**
   * Runs `step` busy from the first moment (set in the same tick, so a second key does nothing), with the looking status and its spinner,
   * and gives it the signal that quit and Escape abort. It gives back what `step` returns, or undefined when Jarbas quit or the user cancelled meanwhile:
   * nothing goes on after either. A cancel has already freed the shell (`cancelDecision`), so a step that ends late leaves the shell alone.
   */
  async function whileReading<T>(step: (signal: AbortSignal) => Promise<T | undefined>): Promise<T | undefined> {
    // No guard of its own: the callers checked the shell is free. Should it be held, it is taken over all the same.
    if (!busy.begin("looking")) busy.change("looking");
    const controller = new AbortController();
    deciding.current = controller;
    let result: T | undefined;
    try {
      result = await step(controller.signal);
    } finally {
      if (deciding.current === controller) {
        deciding.current = undefined;
        if (!quitting.current) busy.end();
      }
    }
    return quitting.current || controller.signal.aborted ? undefined : result;
  }

  /**
   * Escape while a decision runs: it ends at once. Its read and its jump are aborted (their programs are stopped by `runBounded`), the shell is free,
   * and the status says so; a step that answers late shows nothing and opens nothing (`whileReading`). Escape at any other time does nothing here.
   * The busy guard is released a microtask later, not now: the screen handlers that get this same Escape (or a key written right behind it) still see the
   * shell busy, so the list never also takes it as "go Home".
   */
  function cancelDecision(): void {
    const controller = deciding.current;
    if (controller === undefined || quitting.current) return;
    deciding.current = undefined;
    controller.abort();
    running.abort();
    busy.hide();
    setStatus(RUNNING_DECISION_TEXTS.cancelled);
    queueMicrotask(() => { if (deciding.current === undefined && !quitting.current) busy.release(); });
  }

  /**
   * Enter on a session marked as running. Busy with the looking status, and Escape cancels it (`whileReading`). One fresh read first: when the session no longer runs (or the read
   * fails), it opens as before. When it runs, the jump switches to it where Jarbas can reach it (the status says how that went, and Jarbas stays where it
   * is); otherwise the question asks before a second copy opens. Nothing goes on after a quit.
   */
  async function decide(id: OpenId, entry: CatalogEntry): Promise<void> {
    const next = await whileReading((signal) => decideRunning(entry, signal));
    if (next === "open") void openTarget(id, entry);
    else if (next === "ask") setConfirm({ id, entry });
  }

  /**
   * The read and the jump that Enter and the menu's jump row share: one fresh read, then, when the session still runs, the jump. `gone` is a session that
   * no longer runs or a read that failed. Undefined when Jarbas quit meanwhile. The process ID lives only here.
   */
  async function readThenJump(entry: CatalogEntry, signal: AbortSignal): Promise<"gone" | JumpOutcome | undefined> {
    const fresh = await running.fresh();
    // An aborted read answers undefined, which is not "gone": after a quit or a cancel nothing goes on.
    if (quitting.current || signal.aborted) return undefined;
    const pid = fresh === undefined ? undefined : runningPid(entry, fresh);
    if (pid === undefined) return "gone";
    const outcome = jump === undefined ? "unreachable" : await jump(pid, signal);
    return quitting.current || signal.aborted ? undefined : outcome;
  }

  /** The status for a jump that ended: switched or failed. */
  const jumpStatus = (outcome: "switched" | "failed"): string => (outcome === "switched" ? RUNNING_DECISION_TEXTS.switched : RUNNING_DECISION_TEXTS.switchFailed);

  /** What Enter on a running session comes to: open as before, ask first, or nothing more (switched, failed, or quitting). */
  async function decideRunning(entry: CatalogEntry, signal: AbortSignal): Promise<"open" | "ask" | undefined> {
    const result = await readThenJump(entry, signal);
    if (result === undefined) return undefined;
    if (result === "gone") return "open";
    if (result === "unreachable") return "ask";
    setStatus(jumpStatus(result));
    return undefined;
  }

  /**
   * The menu's jump row: the same read and jump as Enter (`readThenJump`), but it only ever says what happened, as a status: it opens nothing and asks nothing
   * (the other rows are the way to open a copy). A session that no longer runs, and a place Jarbas cannot reach, have a status of their own.
   */
  async function jumpFromMenu(entry: CatalogEntry): Promise<void> {
    const result = await whileReading((signal) => readThenJump(entry, signal));
    if (result === undefined) return;
    if (result === "gone") setStatus(RUNNING_DECISION_TEXTS.notRunning);
    else if (result === "unreachable") setStatus(cannotSwitch);
    else setStatus(jumpStatus(result));
  }

  /** The answer to the running question: Yes opens as Enter did before; No does nothing. Off while the shell is busy or the question is gone. */
  function answerRunning(answer: string): void {
    const pending = getConfirm();
    if (pending === undefined || busy.isBusy()) return;
    setConfirm(undefined);
    if (answer === "yes") void openTarget(pending.id, pending.entry);
  }

  return {
    confirm,
    getConfirm,
    markedRunning,
    openChecked,
    jumpFromMenu,
    cancelDecision,
    answerRunning,
    /** The question's Escape: it closes, and nothing opens. No busy check, as before: it only closes the question. */
    closeQuestion: (): void => { setConfirm(undefined); },
    /** Quit: the decision's read and jump are aborted. Unlike Escape it frees nothing: the step's late end sees the quit flag and leaves the shell busy (`whileReading`). */
    abort: (): void => { deciding.current?.abort(); },
  };
}
