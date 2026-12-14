import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { PROBE_STOP_WAIT_MS } from "../inventory/check.js";
import type { OpenSession, PrepareOpen } from "../launch/open.js";
import type { TuiData } from "./app.js";
import type { VersionProbe } from "../inventory/probe.js";
import type { Reply } from "../../test/fake-opencode.js";
import { realProbe } from "../../test/real-version-probe.js";
import { CTRL_C, ENTER, ESCAPE, KITTY, enterArea, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, here, listLive, onHome } from "../../test/home-app-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App version checks that outlive Home", () => {
  const HANG: Reply = { hang: true, ignoreTerm: true };
  /** Two of these (SIGTERM, then SIGKILL) are 400 ms: longer than a key press, shorter than the 700 ms wait before a handoff. */
  const SLOW_GRACE_MS = 200;
  const TWO = (): CatalogEntry[] => [here("Alpha"), here("Beta")];
  const FULL_STOP = { signals: [["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"]], exited: [true, true, true], handlers: 0 };

  it("starts the three checks at the first paint, without a key, and keeps them running while the user goes Home, Sessions, and back", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const view = drawApp({ versions: real.probe, entries: TWO() });
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await enterArea(view, view.tree);
    await listLive(view);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(real.fake.children).toHaveLength(3);
    expect(real.live()).toBe(3); // Leaving Home stops nothing.
  });

  it("never has more than three checks alive, nor more than three guard handlers per event, however often r runs them again", async () => {
    const real = realProbe(HANG);
    const view = drawApp({ versions: real.probe });
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ 2 · MCP servers/); }); // Home takes keys (`j` clamps, so repeating it is harmless).
    await press(view.stdin, "r", "r", "r", "r", "r", "r");
    await vi.waitFor(() => { expect(real.fake.children.length).toBeGreaterThan(3); });
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    // The fake child counts as ended (`exitCode`) as soon as it is killed, but emits `exit` and `close` one turn later, and the guard's handlers go
    // only then: so the handler count is waited for too, not read at once after the children end.
    await vi.waitFor(() => {
      expect(real.live()).toBe(0);
      expect(real.state().handlers).toBe(0);
    }, { timeout: 3000 });
    expect(real.peakLive()).toBeLessThanOrEqual(3);
    expect(real.peakHandlers()).toBeLessThanOrEqual(3);
  });

  it("stops the checks when Jarbas quits, with SIGTERM and then SIGKILL", async () => {
    const real = realProbe(HANG);
    const view = drawApp({ versions: real.probe, entries: TWO() });
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ 2 · MCP servers/); });
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    // Unmounting aborted them: well before the 2 second deadline would have.
    await vi.waitFor(() => { expect(real.state().exited).toEqual([true, true, true]); }, { timeout: 1000 });
    expect(real.state().signals).toEqual(FULL_STOP.signals);
  });

  it("starts the next run only after the aborted one has ended", async () => {
    let finishFirst: () => void = () => undefined;
    const runs: AbortSignal[] = [];
    const probe = vi.fn<VersionProbe>((_onUpdate, signal) => {
      runs.push(signal);
      return runs.length === 1 ? new Promise<void>((resolve) => { finishFirst = resolve; }) : Promise.resolve();
    });
    const view = drawApp({ versions: probe });
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    // The first run's own results are what make Home take keys, so go through its update first.
    await vi.waitFor(() => { expect(view.running()).toBe(true); });
    await pressUntil(view.stdin, "r", () => { expect(runs[0]?.aborted).toBe(true); }); // Aborts the first run, which is still going.
    expect(probe).toHaveBeenCalledOnce(); // The second must wait.
    finishFirst();
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledTimes(2); });
    expect(runs[1]?.aborted).toBe(false);
  });

  describe("no version check runs next to the programs a sync or an open starts", () => {
    const DIES_ON_TERM: Reply = { hang: true };
    const signalled = (real: ReturnType<typeof realProbe>): boolean => real.state().signals.length > 0 && real.state().signals.every((signals) => signals.includes("SIGTERM"));

    it("never has a version child alive while the reload of Home's r runs, and starts the checks again only after it", async () => {
      const real = realProbe(DIES_ON_TERM);
      let finish: (data: TuiData) => void = () => undefined;
      const atReload: boolean[] = [];
      const reload = vi.fn(() => { atReload.push(signalled(real)); return new Promise<TuiData>((resolve) => { finish = resolve; }); });
      const view = drawApp({ versions: real.probe, reload });
      await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
      await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ 2 · MCP servers/); }); // Home takes keys.
      await press(view.stdin, "r");
      await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
      expect(atReload).toEqual([true]); // The children were signalled before the reload started.
      await vi.waitFor(() => { expect(real.live()).toBe(0); }); // And they are gone while the reload is still running.
      expect(real.fake.children).toHaveLength(3); // None was started next to it.
      finish({ entries: [], notices: [] });
      await vi.waitFor(() => { expect(real.fake.children).toHaveLength(6); }); // The checks start again once it has resolved.
    });

    it("signals the version children before the reload of the list's r starts, and does not start them again", async () => {
      const real = realProbe(DIES_ON_TERM);
      let finish: (data: TuiData) => void = () => undefined;
      const atReload: boolean[] = [];
      const reload = vi.fn(() => { atReload.push(signalled(real)); return new Promise<TuiData>((resolve) => { finish = resolve; }); });
      const view = drawApp({ versions: real.probe, reload, entries: TWO() });
      await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
      await enterArea(view, view.tree);
      await listLive(view);
      await press(view.stdin, "r");
      await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
      expect(atReload).toEqual([true]);
      finish({ entries: TWO(), notices: [] });
      await vi.waitFor(() => { expect(view.frame()).toContain("Sync finished."); });
      expect(real.fake.children).toHaveLength(3); // The list's r only syncs.
      expect(real.live()).toBe(0);
    });

    it.each([
      ["Enter (here)", ENTER, "open"],
      ["Ctrl+Enter (here and quit)", KITTY.ctrlEnter, "prepare"],
    ] as const)("signals the version children before %s starts the open or its checks", async (_name, key, spy) => {
      const real = realProbe(DIES_ON_TERM);
      const atCall: boolean[] = [];
      const open = vi.fn<OpenSession>(async () => { atCall.push(signalled(real)); return "opened"; });
      const prepare = vi.fn<PrepareOpen>(async () => { atCall.push(signalled(real)); return { refusal: "the test stops here" }; });
      const view = drawApp({ versions: real.probe, open, prepare, entries: TWO() });
      await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
      await enterArea(view, view.tree);
      await listLive(view);
      await press(view.stdin, key); // Once: it is not a key to repeat.
      await vi.waitFor(() => { expect(spy === "open" ? open : prepare).toHaveBeenCalledOnce(); });
      expect(atCall).toEqual([true]);
    });
  });

  /** An app that was on Home with three hanging checks, and is now on the Sessions list, ready for the key that opens a session. */
  async function onListWithChecksRunning(real: ReturnType<typeof realProbe>, open: OpenSession) {
    const view = drawApp({ versions: real.probe, open, entries: TWO() });
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await enterArea(view, view.tree);
    await listLive(view);
    return view;
  }

  it("has stopped every check before the terminal is handed over to open a session here, with the checks started on Home", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS); // Stopping takes 400 ms: still going when Enter is pressed.
    const atHandoff: { signals: string[][]; exited: boolean[]; handlers: number }[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push(real.state()); });
      return "opened";
    });
    const view = await onListWithChecksRunning(real, openHere);
    expect(real.live()).toBe(3); // Home, then Sessions, and the checks still run: this is the case.
    await press(view.stdin, ENTER); // Once: Enter is not a key to repeat.
    await vi.waitFor(() => { expect(atHandoff).toHaveLength(1); });
    expect(openHere).toHaveBeenCalledOnce();
    // Both signals were sent, every child had ended, and the guard had let go of the process: nothing is alive when the terminal is handed over.
    expect(atHandoff[0]).toEqual(FULL_STOP);
  });

  it("shows `unknown`, not `checking` for good, for a check that the handoff stopped", async () => {
    const real = realProbe(HANG, 20);
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => { await handoff(async () => undefined); return "opened"; });
    const view = await onListWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(openHere).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.frame()).toContain("opened"); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.frame()).toMatch(/Claude\s+unknown/);
    expect(view.frame()).not.toContain("checking");
  });

  it("ignores a second Enter written during the wait for the checks to stop: one open only", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const atHandoff: string[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push("handed over"); });
      return "opened";
    });
    const view = await onListWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(openHere).toHaveBeenCalledOnce(); });
    expect(atHandoff).toEqual([]); // Still waiting for the checks to stop.
    await press(view.stdin, ENTER, ENTER);
    await vi.waitFor(() => { expect(atHandoff).toEqual(["handed over"]); });
    expect(openHere).toHaveBeenCalledOnce();
  });

  it("never hands the terminal over when Jarbas is quit during the wait for the checks to stop", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    let handedOver = false;
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => {
      try {
        await handoff(async () => { handedOver = true; });
        return "opened";
      } catch {
        return "quit"; // As the real opener does: a handoff that refuses is a fixed status, not a throw.
      }
    });
    const view = await onListWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(openHere).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C); // During the 400 ms wait: the checks ignore SIGTERM and are still alive.
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    // The open's own result is the marker: it settles when the handoff has finished waiting and has made its second quit check.
    expect(await openHere.mock.results[0]?.value).toBe("quit");
    expect(handedOver).toBe(false);
  });

  it("goes on after the bounded wait when a check does not end, instead of holding the terminal, and not before it", async () => {
    const probe = vi.fn<VersionProbe>(() => new Promise<void>(() => undefined)); // Never ends.
    const atHandoff: string[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => { await handoff(async () => { atHandoff.push("handed over"); }); return "opened"; });
    const view = drawApp({ versions: probe, open: openHere, entries: TWO() });
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    await enterArea(view, view.tree);
    await listLive(view);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // The wait's timer starts inside this write, so the clock below counts from the Enter.
      view.stdin.write(ENTER);
      expect(openHere).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(PROBE_STOP_WAIT_MS - 1);
      expect(atHandoff).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(atHandoff).toEqual(["handed over"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not leave an unhandled rejection, and settles the cells as unknown, when the probe throws", async () => {
    for (const versions of [async (): Promise<void> => { throw new Error("boom /Users/someone"); }, ((): Promise<void> => { throw new Error("boom"); }) as VersionProbe]) {
      const view = drawApp({ versions, entries: [here("Alpha")] });
      await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+unknown/); });
      expect(view.frame()).not.toContain("checking");
      expect(view.frame()).not.toContain("boom");
      cleanup();
    }
  });
});
