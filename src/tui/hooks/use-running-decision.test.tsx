import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../../catalog/catalog.js";
import type { SetupChoice } from "../../config/setup.js";
import type { JumpOutcome } from "../../launch/jump.js";
import type { RunningSession } from "../../providers/running.js";
import { entry, settleLoop } from "../../../test/tui-fixtures.js";
import { useBusy } from "./use-busy.js";
import { RUNNING_DECISION_TEXTS, useRunningDecision } from "./use-running-decision.js";

afterEach(() => { cleanup(); });

type Decision = ReturnType<typeof useRunningDecision>;

const SHOWN: SetupChoice = { clis: ["claude-code"], features: ["running"] };
const HIDDEN: SetupChoice = { clis: ["claude-code"], features: ["sync"] };
const CANNOT_SWITCH = "Jarbas cannot switch to the terminal where it runs.";
const PID = 4242;

/** A promise the test settles when it says so. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const runningOf = (session: CatalogEntry): RunningSession => ({ provider: session.provider, nativeId: session.nativeSessionId, pid: PID, status: "busy" });

/** Ends once every microtask queued before it has run (they run in order): the cancel's release among them. */
const afterMicrotasks = (): Promise<void> => new Promise((resolve) => { queueMicrotask(resolve); });

interface Options {
  /** False: no jump is wired (`TuiProps.jump` absent), so no place can be reached. */
  jump?: boolean;
  saved?: SetupChoice | undefined;
}

/**
 * The hook in a component with the real busy state and fakes for everything else. `log` is every call the hook made, in order, so a test pins the order.
 * Each fresh read and each jump waits until the test settles it (`reads`, `jumps`). The fake running read's `abort` answers the read in flight with
 * undefined, as the real one does. `alpha` has a running mark from the start; `beta` has none.
 */
function draw(options: Options = {}) {
  const log: string[] = [];
  const alpha = entry();
  const beta = entry();
  const world = { saved: "saved" in options ? options.saved : SHOWN, sessions: [runningOf(alpha)], covered: false, quitting: { current: false } };
  const reads: ReturnType<typeof deferred<RunningSession[] | undefined>>[] = [];
  const jumps: { pid: number; signal: AbortSignal; resolve: (outcome: JumpOutcome) => void }[] = [];
  const openTarget = vi.fn(async (id: string): Promise<void> => { log.push(`openTarget:${id}`); });
  const jump = vi.fn((pid: number, signal: AbortSignal): Promise<JumpOutcome> => {
    log.push(`jump:${pid}`);
    const gate = deferred<JumpOutcome>();
    jumps.push({ pid, signal, resolve: gate.resolve });
    return gate.promise;
  });
  const api: { decision?: Decision; busy?: ReturnType<typeof useBusy> } = {};
  function Host() {
    const busy = useBusy(undefined);
    const decision = useRunningDecision({
      targets: { openTarget, jump: options.jump === false ? undefined : jump },
      saved: { get: () => world.saved },
      list: { covered: () => world.covered },
      shell: {
        busy: {
          begin: (kind) => { const taken = busy.begin(kind); log.push(`busy.begin:${kind}:${taken}`); return taken; },
          change: (kind) => { log.push(`busy.change:${kind}`); busy.change(kind); },
          end: () => { log.push("busy.end"); busy.end(); },
          hide: () => { log.push("busy.hide"); busy.hide(); },
          release: () => { log.push("busy.release"); busy.release(); },
          isBusy: busy.isBusy,
        },
        running: {
          getSessions: () => world.sessions,
          fresh: () => {
            log.push("running.fresh");
            const gate = deferred<RunningSession[] | undefined>();
            reads.push(gate);
            return gate.promise;
          },
          abort: () => { log.push("running.abort"); for (const read of reads) read.resolve(undefined); },
        },
        quitting: world.quitting,
      },
      show: { setStatus: (text) => { log.push(`status:${text}`); }, cannotSwitch: CANNOT_SWITCH },
    });
    api.decision = decision;
    api.busy = busy;
    return <Text>{`busy:${busy.kind ?? "-"} confirm:${decision.confirm?.id ?? "-"}`}</Text>;
  }
  const view = render(<Host />);
  const decision = (): Decision => { if (!api.decision) throw new Error("not drawn"); return api.decision; };
  const busy = (): ReturnType<typeof useBusy> => { if (!api.busy) throw new Error("not drawn"); return api.busy; };
  /** The fresh read answers: `alpha` still runs. */
  const stillRuns = (): void => { reads.at(-1)?.resolve([runningOf(alpha)]); };
  return { ...view, log, world, reads, jumps, openTarget, jump, decision, busy, alpha, beta, stillRuns };
}

describe("useRunningDecision, Enter on a session", () => {
  it("without a mark: opens as it always did, with no read and no busy state of its own", () => {
    const view = draw();
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual(["openTarget:here"]);
  });

  it("with a mark: busy and reading in the same tick, then the jump with the process ID; a switch says so and frees the shell", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh"]);
    expect(view.busy().isBusy()).toBe(true);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
    expect(view.jumps[0]?.pid).toBe(PID);
    view.jumps[0]?.resolve("switched");
    await vi.waitFor(() => { expect(view.log).toContain("busy.end"); });
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh", `jump:${PID}`, `status:${RUNNING_DECISION_TEXTS.switched}`, "busy.end"]);
    expect(view.openTarget).not.toHaveBeenCalled();
    expect(view.busy().isBusy()).toBe(false);
  });

  it("a session that no longer runs opens as before, once the shell is free: no jump", async () => {
    const view = draw();
    view.decision().openChecked("here-quit", view.alpha);
    view.reads[0]?.resolve([]);
    await vi.waitFor(() => { expect(view.openTarget).toHaveBeenCalledOnce(); });
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh", "busy.end", "openTarget:here-quit"]);
    expect(view.jump).not.toHaveBeenCalled();
  });

  it("a fresh read that fails opens as before too", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.reads[0]?.resolve(undefined);
    await vi.waitFor(() => { expect(view.openTarget).toHaveBeenCalledOnce(); });
    expect(view.jump).not.toHaveBeenCalled();
  });

  it("a failed jump shows its text and frees the shell: nothing opens and nothing asks", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
    view.jumps[0]?.resolve("failed");
    await vi.waitFor(() => { expect(view.log).toContain("busy.end"); });
    expect(view.log.slice(-2)).toEqual([`status:${RUNNING_DECISION_TEXTS.switchFailed}`, "busy.end"]);
    expect(view.busy().isBusy()).toBe(false);
    expect(view.decision().getConfirm()).toBeUndefined();
    expect(view.openTarget).not.toHaveBeenCalled();
  });

  it("a second Enter in the same tick does nothing: one busy start, one read", () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.decision().openChecked("here", view.alpha);
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh"]);
  });

  it("does nothing while the list is covered, while the question is open, or while the shell is busy", async () => {
    const view = draw();
    view.world.covered = true;
    view.decision().openChecked("here", view.beta);
    view.world.covered = false;
    expect(view.busy().begin("syncing")).toBe(true);
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual([]);
    view.busy().end();
    await askQuestion(view);
    view.log.length = 0;
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual([]);
  });

  it("no mark while the saved choice hides the marks, or before the first save: the session opens as it always did", () => {
    for (const saved of [HIDDEN, undefined]) {
      const view = draw({ saved });
      expect(view.decision().markedRunning(view.alpha), String(saved?.features)).toBe(false);
      view.decision().openChecked("here", view.alpha);
      expect(view.log, String(saved?.features)).toEqual(["openTarget:here"]);
      cleanup();
    }
  });
});

/** Enter on `alpha`, the read answers that it still runs, and the jump cannot reach it: the question is open and the shell free. */
async function askQuestion(view: ReturnType<typeof draw>, id: "here" | "tmux-window" = "here"): Promise<void> {
  view.decision().openChecked(id, view.alpha);
  view.stillRuns();
  await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
  view.jumps[0]?.resolve("unreachable");
  await vi.waitFor(() => { expect(view.lastFrame()).toContain(`confirm:${id}`); });
}

describe("useRunningDecision, the question", () => {
  it("opens when the session runs where Jarbas cannot reach it, with the shell free", async () => {
    const view = draw();
    await askQuestion(view, "tmux-window");
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh", `jump:${PID}`, "busy.end"]);
    expect(view.decision().getConfirm()).toEqual({ id: "tmux-window", entry: view.alpha });
    expect(view.busy().isBusy()).toBe(false);
  });

  it("opens with no jump wired: nothing to try, so it asks", async () => {
    const view = draw({ jump: false });
    view.decision().openChecked("here", view.alpha);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("confirm:here"); });
    expect(view.jump).not.toHaveBeenCalled();
  });

  it("Yes opens the target it was asked for, once", async () => {
    const view = draw();
    await askQuestion(view, "tmux-window");
    view.log.length = 0;
    view.decision().answerRunning("yes");
    view.decision().answerRunning("yes");
    expect(view.log).toEqual(["openTarget:tmux-window"]);
    expect(view.decision().getConfirm()).toBeUndefined();
  });

  it("No closes it and opens nothing", async () => {
    const view = draw();
    await askQuestion(view);
    view.log.length = 0;
    view.decision().answerRunning("no");
    expect(view.log).toEqual([]);
    expect(view.decision().getConfirm()).toBeUndefined();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("confirm:-"); });
  });

  it("an answer while the shell is busy does nothing, and the question stays", async () => {
    const view = draw();
    await askQuestion(view);
    expect(view.busy().begin("syncing")).toBe(true);
    view.log.length = 0;
    view.decision().answerRunning("yes");
    expect(view.log).toEqual([]);
    expect(view.decision().getConfirm()).toBeDefined();
  });

  it("its Escape closes it without a busy check and opens nothing", async () => {
    const view = draw();
    await askQuestion(view);
    expect(view.busy().begin("syncing")).toBe(true);
    view.log.length = 0;
    view.decision().closeQuestion();
    expect(view.decision().getConfirm()).toBeUndefined();
    expect(view.log).toEqual([]);
  });
});

const busyOf = (view: ReturnType<typeof draw>) => ({ held: view.busy().isBusy(), log: view.log });

describe("useRunningDecision, Escape", () => {
  it("during the read: aborts the decision and the read, draws the shell free, says so, and frees the guard a microtask later", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.log.length = 0;
    view.decision().cancelDecision();
    expect(view.log).toEqual(["running.abort", "busy.hide", `status:${RUNNING_DECISION_TEXTS.cancelled}`]);
    await vi.waitFor(() => { expect(view.log).toContain("busy.release"); });
    await settleLoop();
    // The read answered undefined (aborted): no jump, no open, no status, and the late end leaves the shell to the cancel.
    expect(view.log).toEqual(["running.abort", "busy.hide", `status:${RUNNING_DECISION_TEXTS.cancelled}`, "busy.release"]);
    expect(view.jump).not.toHaveBeenCalled();
    expect(view.openTarget).not.toHaveBeenCalled();
    expect(view.busy().isBusy()).toBe(false);
  });

  it("in the same tick as Enter: the shell stays busy until the microtask, and the late end of the step never frees it a second time", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.decision().cancelDecision();
    expect(view.busy().isBusy()).toBe(true);
    await afterMicrotasks();
    expect(view.busy().isBusy()).toBe(false);
    await settleLoop();
    expect(view.log).not.toContain("busy.end");
  });

  it("a key right behind it is not taken by the list: the guard still holds in that tick, so Enter does nothing", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.decision().cancelDecision();
    view.log.length = 0;
    // The list's `blocked` is `blocked() || busy.isBusy()`: true here, so its Escape ("go Home") and its Enter do nothing.
    expect(view.busy().isBusy()).toBe(true);
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual([]);
    await afterMicrotasks();
    view.decision().openChecked("here", view.beta);
    expect(view.log).toEqual(["busy.release", "openTarget:here"]);
  });

  it("during the jump: aborts its signal, and a late switch shows nothing", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
    view.decision().cancelDecision();
    expect(view.jumps[0]?.signal.aborted).toBe(true);
    view.log.length = 0;
    view.jumps[0]?.resolve("switched");
    await settleLoop();
    expect(view.log).toEqual(["busy.release"]);
  });

  it("a decision started right behind it keeps the shell: the cancel's late release leaves a new decision alone", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.decision().cancelDecision();
    // Not reachable from the list today (its guard still holds); the menu's jump row takes the shell over, as `whileReading` allows.
    void view.decision().jumpFromMenu(view.alpha);
    await afterMicrotasks();
    expect(view.log).not.toContain("busy.release");
    expect(view.busy().isBusy()).toBe(true);
  });

  it("with no decision running does nothing: no status, the busy state as it was", () => {
    const view = draw();
    view.decision().cancelDecision();
    expect(busyOf(view)).toEqual({ held: false, log: [] });
    expect(view.busy().begin("syncing")).toBe(true);
    view.decision().cancelDecision();
    expect(busyOf(view)).toEqual({ held: true, log: [] });
  });
});

describe("useRunningDecision, quit", () => {
  it("during the read: the decision is aborted, nothing goes on, and the shell stays busy while Jarbas quits", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.log.length = 0;
    // As `quit`: the decision is aborted, then the quit flag is set in the same tick.
    view.decision().abort();
    view.world.quitting.current = true;
    // An Escape while the read still runs after a quit does nothing: no status, no release.
    view.decision().cancelDecision();
    await afterMicrotasks();
    expect(view.log).toEqual([]);
    view.stillRuns();
    await settleLoop();
    expect(view.log).toEqual([]);
    expect(view.jump).not.toHaveBeenCalled();
    expect(view.busy().isBusy()).toBe(true);
  });

  it("the quit flag alone stops it after the read: no jump, no open (defence for a quit that has not aborted the decision)", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.log.length = 0;
    view.world.quitting.current = true;
    view.stillRuns();
    await settleLoop();
    expect(view.log).toEqual([]);
    expect(view.busy().isBusy()).toBe(true);
  });

  it("during the jump: its signal is aborted, and a late switch shows nothing", async () => {
    const view = draw();
    view.decision().openChecked("here", view.alpha);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
    view.log.length = 0;
    view.decision().abort();
    view.world.quitting.current = true;
    expect(view.jumps[0]?.signal.aborted).toBe(true);
    view.jumps[0]?.resolve("switched");
    await settleLoop();
    expect(view.log).toEqual([]);
    expect(view.busy().isBusy()).toBe(true);
  });
});

describe("useRunningDecision, the menu's jump row", () => {
  it("reads fresh and jumps, busy from the first moment; a switch frees the shell, then says so", async () => {
    const view = draw();
    void view.decision().jumpFromMenu(view.alpha);
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh"]);
    view.stillRuns();
    await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); });
    view.jumps[0]?.resolve("switched");
    await vi.waitFor(() => { expect(view.log).toContain(`status:${RUNNING_DECISION_TEXTS.switched}`); });
    // Unlike Enter, the status comes once the shell is free: the menu's flow says what happened after the decision ended.
    expect(view.log).toEqual(["busy.begin:looking:true", "running.fresh", `jump:${PID}`, "busy.end", `status:${RUNNING_DECISION_TEXTS.switched}`]);
  });

  it("takes the shell over when it is held, as `pick` relies on", () => {
    const view = draw();
    expect(view.busy().begin("syncing")).toBe(true);
    void view.decision().jumpFromMenu(view.alpha);
    expect(view.log).toEqual(["busy.begin:looking:false", "busy.change:looking", "running.fresh"]);
  });

  const cases: { name: string; settle: (view: ReturnType<typeof draw>) => Promise<void> | void; status: string }[] = [
    { name: "a session that no longer runs", settle: (view) => { view.reads[0]?.resolve([]); }, status: RUNNING_DECISION_TEXTS.notRunning },
    {
      name: "a place Jarbas cannot reach",
      settle: async (view) => { view.stillRuns(); await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); }); view.jumps[0]?.resolve("unreachable"); },
      status: CANNOT_SWITCH,
    },
    {
      name: "a failed jump",
      settle: async (view) => { view.stillRuns(); await vi.waitFor(() => { expect(view.jumps).toHaveLength(1); }); view.jumps[0]?.resolve("failed"); },
      status: RUNNING_DECISION_TEXTS.switchFailed,
    },
  ];
  for (const { name, settle, status } of cases) {
    it(`${name}: a status only, never an open or the question`, async () => {
      const view = draw();
      const jumping = view.decision().jumpFromMenu(view.alpha);
      await settle(view);
      await jumping;
      expect(view.log.filter((line) => line.startsWith("status:"))).toEqual([`status:${status}`]);
      expect(view.openTarget).not.toHaveBeenCalled();
      expect(view.decision().getConfirm()).toBeUndefined();
      expect(view.busy().isBusy()).toBe(false);
    });
  }
});
