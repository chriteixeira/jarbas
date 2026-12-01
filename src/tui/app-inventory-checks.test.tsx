import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { OpenSession, PrepareOpen } from "../launch/open.js";
import { VERSION_STOP_WAIT_MS, runVersionCheck } from "../inventory/check.js";
import { INVENTORY_PROVIDERS, createInventoryProbe } from "../inventory/probe.js";
import type { InventoryProbe, ProbeUpdate } from "../inventory/probe.js";
import type { ResumeCommand } from "../launch/command.js";
import type { SessionLister } from "../providers/types.js";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { CTRL_C, ENTER, ESCAPE, KITTY, press, pressUntil, renderUntilExit, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { FOLDER, draw, listLive, screenLive, here, onInventory } from "../../test/inventory-app-fixtures.js";
import { App } from "./app.js";

// Records every `exit(...)` the app calls, so a test can tell "quit" (`undefined`) from "leave with a command" (`{ launch }`), also when
// the second call comes after the first has already ended the app.
const inkExits = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("ink", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ink")>();
  return {
    ...actual,
    useApp: () => {
      const app = actual.useApp();
      return { ...app, exit: (value?: unknown) => { inkExits.calls.push(value); app.exit(value as Error | undefined); } };
    },
  };
});


beforeEach(() => { inkExits.calls.length = 0; });
afterEach(() => { cleanup(); cleanupUntilExit(); });

/**
 * The real probe and the real version runner over a fake spawn: a child that hangs (and, with `ignoreTerm`, ignores SIGTERM, so
 * only the SIGKILL one grace later ends it). It records how many children were alive at once and how many handlers the guard
 * had on the process at once, which is what an overlap of runs would grow.
 */
function realProbe(reply: Reply, graceMs = 40) {
  const fake = scriptedOpencode(() => reply);
  const registered = new Map<string, number>();
  let peakHandlers = 0;
  const hook = {
    once: (event: string) => { registered.set(event, (registered.get(event) ?? 0) + 1); peakHandlers = Math.max(peakHandlers, registered.get(event) ?? 0); },
    off: (event: string) => { registered.set(event, (registered.get(event) ?? 1) - 1); },
  };
  const live = (): number => fake.children.filter((child) => child.exitCode === undefined).length;
  let peakLive = 0;
  const listers: SessionLister[] = INVENTORY_PROVIDERS.map((provider) => ({
    provider, detect: async () => ({ cli: "found" as const, path: `/opt/mirante-test/bin/${provider}` }), list: async () => ({ sessions: [], skipped: 0 }),
  }));
  const probe = createInventoryProbe({
    listers, detectTimeoutMs: 100, granted: async () => new Set(INVENTORY_PROVIDERS),
    checkVersion: (program, signal) => runVersionCheck(program, {
      graceMs, signal, processHook: hook,
      spawnProcess: (command, args) => { peakLive = Math.max(peakLive, live() + 1); return fake.spawnProcess(command, args); },
    }),
  });
  /** What the fake children have been through, as the code sees it at this moment. */
  const state = () => ({ signals: fake.children.map((child) => [...child.signals]), exited: fake.children.map((child) => child.exitCode !== undefined), handlers: [...registered.values()].reduce((a, b) => a + b, 0) });
  return { probe, fake, live, state, peakLive: () => peakLive, peakHandlers: () => peakHandlers };
}

describe("App inventory screen, checks that outlive the screen", () => {
  const HANG: Reply = { hang: true, ignoreTerm: true };
  /** Two of these (SIGTERM, then SIGKILL) are 400 ms: longer than a key press, shorter than the 700 ms wait before a handoff. */
  const SLOW_GRACE_MS = 200;
  const noUpdate = (): void => undefined;
  const TWO = (): CatalogEntry[] => [here("Alpha"), here("Beta")];

  it("never has more than three checks alive, nor more than three guard handlers per event, however fast the screen is opened and closed", async () => {
    const real = realProbe(HANG);
    const view = draw({ inventory: real.probe }, TWO());
    await listLive(view);
    // Eight toggles, written one after the other without waiting for a render: each open is a new run, and a toggle that is lost changes
    // which ones those are, so nothing below depends on which.
    await press(view.stdin, "i", "i", "i", "i", "i", "i", "i", "i");
    await vi.waitFor(() => { expect(real.fake.children.length).toBeGreaterThan(0); });
    // Closed for good, whichever way the toggles fell (Escape on the list does nothing here): then every started check is stopped.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    await vi.waitFor(() => { expect(real.live()).toBe(0); }, { timeout: 3000 });
    expect(real.peakLive()).toBeLessThanOrEqual(3);
    expect(real.peakHandlers()).toBeLessThanOrEqual(3);
    expect(real.state().handlers).toBe(0);
  });

  it("stops the checks when the screen closes, with SIGTERM and then SIGKILL, and starts none after the user left", async () => {
    const real = realProbe(HANG);
    const view = draw({ inventory: real.probe }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await screenLive(view, noUpdate);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    // Well before the 2 second deadline would have ended them: closing the screen is what stopped them.
    await vi.waitFor(() => { expect(real.state().exited).toEqual([true, true, true]); }, { timeout: 1000 });
    expect(real.state().signals).toEqual([["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"]]);
    expect(real.fake.children).toHaveLength(3);
  });

  it("starts the next run only after the aborted one has ended", async () => {
    let finishFirst: () => void = () => undefined;
    const runs: AbortSignal[] = [];
    const updates: ((update: ProbeUpdate) => void)[] = [];
    const probe = vi.fn<InventoryProbe>((onUpdate, signal) => {
      runs.push(signal);
      updates.push(onUpdate);
      return runs.length === 1 ? new Promise<void>((resolve) => { finishFirst = resolve; }) : Promise.resolve();
    });
    const view = draw({ inventory: probe }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    await screenLive(view, (update) => { updates[0]?.(update); });
    await press(view.stdin, "i"); // Closes: aborts the first run, which is still going.
    await vi.waitFor(() => { expect(runs[0]?.aborted).toBe(true); });
    await listLive(view);
    await press(view.stdin, "i"); // Opens again: the second run must wait.
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    expect(probe).toHaveBeenCalledOnce();
    finishFirst();
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledTimes(2); });
    expect(runs[1]?.aborted).toBe(false);
  });

  it("starts no run at all for a screen that was closed before its turn", async () => {
    let finishFirst: () => void = () => undefined;
    const probe = vi.fn<InventoryProbe>(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    const view = draw({ inventory: probe, height: 14 }, TWO());
    await listLive(view);
    await press(view.stdin, "i", "i", "i", "i"); // Open, close, open, close: the second run is queued, then aborted. A lost toggle changes the order, not the outcome below.
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    finishFirst();
    // The list answers a key: the app has run everything that was queued.
    await listLive(view);
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    expect(probe).toHaveBeenCalledOnce();
  });

  it("aborts the checks when Mirante quits", async () => {
    const real = realProbe(HANG);
    const view = draw({ inventory: real.probe }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await screenLive(view, noUpdate);
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    // Unmounting aborted them: well before the 2 second deadline would have.
    await vi.waitFor(() => { expect(real.state().exited).toEqual([true, true, true]); }, { timeout: 1000 });
  });

  /** An app whose open runs `handoff`, and whose inventory screen was opened and closed with three hanging checks. */
  async function closedWithChecksRunning(real: ReturnType<typeof realProbe>, open: OpenSession) {
    const view = draw({ inventory: real.probe, open }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await screenLive(view, noUpdate);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    await listLive(view);
    return view;
  }

  it("has stopped every check before the terminal is handed over to open a session here", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS); // Stopping takes 400 ms: still going when Enter is pressed.
    const atHandoff: { signals: string[][]; exited: boolean[]; handlers: number }[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push(real.state()); });
      return "opened";
    });
    const view = await closedWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER); // Once: Enter is not a key to repeat.
    await vi.waitFor(() => { expect(atHandoff).toHaveLength(1); });
    expect(openHere).toHaveBeenCalledOnce();
    // Both signals were sent, every child had ended, and the guard had let go of the process: nothing is alive when the terminal is handed over.
    expect(atHandoff[0]).toEqual({ signals: [["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"]], exited: [true, true, true], handlers: 0 });
  });

  it("ignores a second Enter written during the wait for the checks to stop: one open only", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const atHandoff: string[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push("handed over"); });
      return "opened";
    });
    const view = await closedWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(openHere).toHaveBeenCalledOnce(); });
    expect(atHandoff).toEqual([]); // Still waiting for the checks to stop.
    await press(view.stdin, ENTER, ENTER);
    await vi.waitFor(() => { expect(atHandoff).toEqual(["handed over"]); });
    expect(openHere).toHaveBeenCalledOnce();
  });

  it("never hands the terminal over when Mirante is quit during the wait for the checks to stop", async () => {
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
    const view = await closedWithChecksRunning(real, openHere);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(openHere).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C); // During the 400 ms wait: the checks ignore SIGTERM and are still alive.
    await vi.waitFor(() => { expect(view.running()).toBe(false); });
    // The open's own result is the marker: it settles when the handoff has finished waiting and has made its second quit check.
    expect(await openHere.mock.results[0]?.value).toBe("quit");
    expect(handedOver).toBe(false);
  });

  /** The real app (`renderUntilExit`), whose `prepare` hands back a command, with the inventory screen opened and closed over three hanging checks. */
  async function leavingWithChecksRunning(real: ReturnType<typeof realProbe>) {
    const command: ResumeCommand = { command: "/opt/mirante-test/bin/claude", args: ["--resume", "abc"], cwd: FOLDER };
    const prepare = vi.fn<PrepareOpen>(async () => ({ command, program: "claude" }));
    const items = TWO();
    let ended = false;
    const tracked: InventoryProbe = async (onUpdate, signal) => { await real.probe(onUpdate, signal); ended = true; };
    const view = renderUntilExit(
      <App
        entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={async () => ""} prepare={prepare}
        tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""}
        iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""}
        inventory={tracked} height={10} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }}
      />,
    );
    const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await screenLive({ frame: () => view.lastFrame() }, noUpdate);
    await pressUntil(view.stdin, ESCAPE, () => { expect(view.lastFrame()).not.toContain("Inventory"); });
    await listLive({ stdin: view.stdin, lines });
    return { view, command, prepare, checksEnded: () => ended };
  }

  it("has stopped every check before it leaves to run a session and quit", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS); // Stopping takes 400 ms: still going when Ctrl+Enter is pressed.
    const { view, command, prepare } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter); // Once: it is not a key to repeat.
    expect(await view.waitUntilExit()).toEqual({ launch: { command, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    // At the moment Mirante exits with its command, every check has been stopped for good, SIGKILL included: an exit that only
    // signalled them (SIGTERM, which they ignore) would leave them alive for the terminal's new owner.
    expect(real.state()).toEqual({ signals: [["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"]], exited: [true, true, true], handlers: 0 });
  });

  it("ignores a second Ctrl+Enter written during the wait for the checks to stop: one prepare, one launch", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const { view, command, prepare } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter);
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, KITTY.ctrlEnter, KITTY.ctrlEnter);
    expect(await view.waitUntilExit()).toEqual({ launch: { command, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    expect(inkExits.calls).toEqual([{ launch: { command, program: "claude" } }]);
  });

  it("does not leave with a command when Mirante is quit during the wait for the checks to stop", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const { view, prepare, checksEnded } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter);
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C); // During the 400 ms wait.
    expect(await view.waitUntilExit()).toBeUndefined();
    // The checks end; the macrotask after that lets the wait's continuation (all microtasks) run, and it must not exit with the command.
    await vi.waitFor(() => { expect(checksEnded()).toBe(true); });
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    expect(inkExits.calls).toEqual([undefined]);
  });

  it("does not leave with a command when Mirante is quit while the check of Ctrl+Enter is still running", async () => {
    const command: ResumeCommand = { command: "/opt/mirante-test/bin/claude", args: ["--resume", "abc"], cwd: FOLDER };
    let finish: (prepared: Awaited<ReturnType<PrepareOpen>>) => void = () => undefined;
    const prepare = vi.fn<PrepareOpen>(() => new Promise((resolve) => { finish = resolve; }));
    const view = draw({ prepare }, TWO());
    await listLive(view);
    await press(view.stdin, KITTY.ctrlEnter); // Once: it is not a key to repeat.
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(inkExits.calls).toEqual([undefined]); });
    finish({ command, program: "claude" });
    await prepare.mock.results[0]?.value; // The app awaits this same promise first, so its continuation has started by now.
    // What follows is only microtasks (the wait for the checks to stop): a fixed number of turns lets all of them run.
    for (let turn = 0; turn < 20; turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
    expect(inkExits.calls).toEqual([undefined]);
  });

  it("goes on after the bounded wait when a check does not end, instead of holding the terminal, and not before it", async () => {
    const updates: ((update: ProbeUpdate) => void)[] = [];
    const probe = vi.fn<InventoryProbe>((onUpdate) => { updates.push(onUpdate); return new Promise<void>(() => undefined); }); // Never ends.
    const atHandoff: string[] = [];
    const openHere = vi.fn<OpenSession>(async (_entry, handoff) => { await handoff(async () => { atHandoff.push("handed over"); }); return "opened"; });
    const view = draw({ inventory: probe, open: openHere }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(probe).toHaveBeenCalledOnce(); });
    await screenLive(view, (update) => { updates[0]?.(update); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    await listLive(view);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // The wait's timer starts inside this write, so the clock below counts from the Enter.
      view.stdin.write(ENTER);
      expect(openHere).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(VERSION_STOP_WAIT_MS - 1);
      expect(atHandoff).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(atHandoff).toEqual(["handed over"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not leave an unhandled rejection, and settles the cells as unknown, when the probe throws", async () => {
    for (const inventory of [async (): Promise<void> => { throw new Error("boom /Users/someone"); }, ((): Promise<void> => { throw new Error("boom"); }) as InventoryProbe]) {
      const view = draw({ inventory }, [here("Alpha")]);
      await press(view.stdin, "i");
      await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+unknown/); });
      expect(view.frame()).not.toContain("checking");
      expect(view.frame()).not.toContain("boom");
      cleanup();
    }
  });

  it("loads again, in the same mount, after a probe rejected: the next run is not skipped", async () => {
    const updates: ((update: ProbeUpdate) => void)[] = [];
    const probe = vi.fn<InventoryProbe>(async (onUpdate) => {
      updates.push(onUpdate);
      if (updates.length === 1) throw new Error("boom");
      onUpdate({ provider: "codex", version: { state: "version", version: "0.167.2" } });
    });
    const view = draw({ inventory: probe }, TWO());
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+unknown/); }); // Run 1 rejected: its cells settled as unknown, and it ended.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    await listLive(view);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Codex\s+0\.167\.2/); });
    expect(probe).toHaveBeenCalledTimes(2);
  });
});
