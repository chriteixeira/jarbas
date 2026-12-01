import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { OpenSession, PrepareOpen } from "../launch/open.js";
import { VERSION_STOP_WAIT_MS, runVersionCheck } from "../inventory/check.js";
import { INVENTORY_PROVIDERS, createInventoryProbe } from "../inventory/probe.js";
import type { InventoryProbe, ProbeUpdate } from "../inventory/probe.js";
import type { ResumeCommand } from "../launch/command.js";
import type { SessionLister } from "../providers/types.js";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { ARROW_DOWN, CTRL_C, ENTER, ESCAPE, KITTY, cleanupUntilExit, entry, press, pressUntil, renderUntilExit } from "../../test/tui-fixtures.js";
import { App } from "./app.js";
import type { TuiData, TuiProps } from "./app.js";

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

const FOLDER = "/home/me/project/mirante";

/** An inventory probe that does nothing by itself: the test calls `emit` for the run it wants, as the real checks would. */
function fakeProbe() {
  const runs: ((update: ProbeUpdate) => void)[] = [];
  const probe = vi.fn<InventoryProbe>(async (onUpdate) => { runs.push(onUpdate); });
  return { probe, runs, emit: (run: number, update: ProbeUpdate): void => { runs[run]?.(update); } };
}

function draw(props: Partial<TuiProps> = {}, items: CatalogEntry[] = []) {
  const inventory = fakeProbe();
  const open = vi.fn<OpenSession>(async () => "opened");
  const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "the test did not expect a check" }));
  const reload = vi.fn(async (): Promise<TuiData> => ({ entries: items, notices: [] }));
  const view = render(
    <App
      entries={items} notices={[]} reload={reload} open={open} prepare={prepare}
      tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""}
      iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""}
      inventory={inventory.probe} height={10} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }} {...props}
    />,
  );
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  /** Proof that the Inventory screen, once shown, takes keys (see `screenLive`). Only for the fake probe, which the test drives. */
  const live = (): Promise<void> => screenLive({ frame }, (update) => { inventory.emit(inventory.runs.length - 1, update); });
  return { ...view, inventory, open, prepare, reload, frame, lines, live, running: () => view.stdin.listenerCount("readable") > 0 };
}

/** The text of the selected row of the list, or "" when the list is not drawn. */
const selectedRow = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│ > ")) ?? "";

/**
 * Proof that the list takes keys: moves the selection to the other of two rows (Alpha and Beta), writing the key again on every
 * poll until it moved (it clamps at the ends, so repeating is harmless). Ink subscribes a screen's keys in a passive effect that can run after the frame
 * is written, so a key sent right after a screen change can be lost; this is the marker that makes the next key count.
 */
async function listLive(view: { stdin: { write: (data: string) => void }; lines: () => string[] }): Promise<void> {
  const first = selectedRow(view);
  const key = first.includes("Beta") ? "k" : "j"; // The two rows are Alpha and Beta: go to the other one.
  await pressUntil(view.stdin, key, () => { expect(selectedRow(view)).not.toBe(first); });
}

/**
 * Proof that the Inventory screen takes keys: it has nothing a key can harmlessly change, so a probe update is used. A render
 * that comes after the screen's first commit runs that commit's effects first (React flushes pending passive effects before it
 * renders again), so once the update shows, the screen's key subscription is in place. The update is `installed` for OpenCode.
 */
async function screenLive(view: { frame: () => string }, update: (value: ProbeUpdate) => void): Promise<void> {
  update({ provider: "opencode", installed: true });
  await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+yes/); });
}

const here = (title: string, overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title, projectPath: FOLDER, ...overrides });
const onInventory = (view: { frame: () => string }): boolean => view.frame().includes("Inventory");

describe("App inventory screen", () => {
  it("opens on i, shows one row per provider with the counts and the last use, and starts the checks once", async () => {
    const view = draw({}, [
      here("A", { provider: "claude-code", native: { updatedAt: "2026-11-17T10:00:00.000Z" } }),
      here("B", { provider: "claude-code", archived: true, native: { updatedAt: "2026-11-19T11:30:00.000Z" } }),
      here("C", { provider: "claude-code", missing: true, native: { updatedAt: "2026-12-01T00:00:00.000Z" } }),
      here("D", { provider: "codex", native: { updatedAt: "2026-11-18T09:00:00.000Z" } }),
    ]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    expect(view.lines()).toHaveLength(10);
    expect(view.lines()[0]).toMatch(/^╭─ Inventory ─+╮$/);
    expect(view.frame()).toMatch(/Claude\s+checking\s+2 {2}19\/11\/26 11:30/);
    expect(view.frame()).toMatch(/Codex\s+checking\s+1 {2}18\/11\/26 09:00/);
    expect(view.frame()).toMatch(/OpenCode\s+checking\s+0\s*│/);
    expect(view.lines().at(-1)).toBe(" i back · esc back · q quit");
    expect(view.frame()).not.toContain("Sessions ·");
    expect(view.inventory.probe).toHaveBeenCalledOnce();
  });

  it("fills each version in as its check ends", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "codex", installed: true });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Codex\s+yes\s+0\.167\.2/); });
    expect(view.frame()).toMatch(/Claude\s+checking/);
    view.inventory.emit(0, { provider: "claude-code", installed: true });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "unknown" } });
    view.inventory.emit(0, { provider: "opencode", installed: false });
    view.inventory.emit(0, { provider: "opencode", version: { state: "none" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+yes\s+unknown/); });
    expect(view.frame()).toMatch(/OpenCode\s+not found\s+0/);
    expect(view.frame()).not.toContain("checking");
  });

  it("shows `not checked` for a provider the probe did not check", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "claude-code", installed: true });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "not-checked" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+yes\s+not checked/); });
  });

  it.each([["i", "i"], ["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("goes back on %s to the list as it was: search, archived toggle, scope, and selection unchanged", async (_name, back) => {
    const items = [here("Alpha one"), here("Alpha two", { archived: true }), here("Alpha three"), entry({ title: "Alpha elsewhere", projectPath: "/work/api" })];
    const view = draw({}, items);
    // A kept search, the archived toggle on, the whole machine, and the selection moved down.
    await press(view.stdin, "/", "a", "l", "p", ENTER, "a", "s", ARROW_DOWN);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: alp.*archived shown.*2\/4/); });
    const before = view.frame();
    const selected = view.lines().find((line) => line.startsWith("│ > "));
    expect(selected).toBeDefined();

    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await view.live(); // The screen takes keys: the one write below counts, and it is the only one (`i` toggles).
    await press(view.stdin, back);
    await vi.waitFor(() => { expect(view.frame()).toBe(before); });
    expect(view.lines().find((line) => line.startsWith("│ > "))).toBe(selected);
  });

  it("goes back to the list in search mode as it was, when the search was never kept", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "/", "a");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/a_"); });
    // `i` is text while searching: it goes into the query, and the screen does not change.
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/ai_"); });
    expect(onInventory(view)).toBe(false);
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open while the Open in menu is open, and leaves the menu open", async () => {
    const view = draw({ height: 14 }, [here("Alpha")]);
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    // The menu takes keys once `j` has moved its selection off row 1 (repeating `j` is harmless).
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/> [2-6] /); });
    const row = Number(/> ([2-6]) /.exec(view.frame())?.[1]);
    // Now `i` and `j` in order: the `j` moving the menu one row further is the marker that the `i` before it was handled, and ignored.
    await press(view.stdin, "i", "j");
    await vi.waitFor(() => { expect(view.frame()).toContain(`> ${String(row + 1)} `); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).toContain("Open in");
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open for an i that arrives in the same tick as the o that opened the menu", async () => {
    const view = draw({ height: 14 }, [here("Alpha"), here("Beta")]);
    await listLive(view);
    // The list has not drawn the menu yet when the `i` comes, so it passes it on: the menu ref is what refuses it.
    view.stdin.write("o");
    view.stdin.write("i");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/> [2-6] /); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).toContain("Open in");
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open while the shell is busy", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const items = [here("Alpha"), here("Beta")];
    const view = draw({ reload }, items);
    await listLive(view); // The list takes keys (and is on Beta).
    // `r` and `i` in the same tick: the list still takes the `i` (it has not drawn the busy state yet), and the `working` guard is what refuses it.
    view.stdin.write("r");
    view.stdin.write("i");
    await vi.waitFor(() => { expect(view.frame()).toContain("Syncing..."); });
    await press(view.stdin, "i"); // And once more with the busy state drawn.
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync finished."); });
    // Once the shell is free the list takes keys again: `k` moving the selection back to Alpha proves the `i`s before it were ignored, not queued.
    await pressUntil(view.stdin, "k", () => { expect(selectedRow(view)).toContain("Alpha"); });
    expect(onInventory(view)).toBe(false);
    expect(view.inventory.probe).not.toHaveBeenCalled();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    expect(view.inventory.probe).toHaveBeenCalledOnce();
  });

  it("does not let the list's keys reach the list while the Inventory is open", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await view.live();
    await press(view.stdin, ENTER, "r", "o", "s", "a", "/", "j");
    expect(onInventory(view)).toBe(true);
    expect(view.frame()).not.toContain("Open in");
    // Escape is the marker that every key before it was handled. The list is as it was: first row selected, no search, nothing busy.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Alpha");
    expect(view.lines()[0]).not.toContain("search");
    expect(view.lines()[0]).not.toContain("archived shown");
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Open in");
  });

  it("does not let a key that arrives in the same tick as i reach the list", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    // One ordered write: the list has not drawn the Inventory yet when the keys after `i` come. Enter and `r` are callbacks; `a`, `j`, `s`, and `/` are the list's own keys.
    for (const key of ["i", ENTER, "r", "a", "j", "s", "/"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    // Escape is the marker that the keys before it were handled.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    expect(view.lines().at(-2)).not.toContain("Syncing");
    expect(view.lines().at(-2)).not.toContain("/");
    expect(view.lines()[0]).not.toContain("archived shown");
    expect(view.lines()[0]).toContain("~/project/mirante");
    expect(selectedRow(view)).toContain("Alpha");
    expect(view.open).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("quits on q and on Ctrl+C", async () => {
    for (const quit of ["q", CTRL_C]) {
      const view = draw({}, [here("Alpha")]);
      expect(view.running()).toBe(true);
      await press(view.stdin, "i");
      await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
      await view.live();
      await press(view.stdin, quit);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
    }
  });

  it("drops a result that arrives after the screen closed, and never lets it into a later screen", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    const first = selectedRow(view);
    view.inventory.emit(0, { provider: "codex", installed: true });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "9.9.9" } });
    // The selection moving is the marker that the app handled what came after the late result.
    await pressUntil(view.stdin, "j", () => { expect(selectedRow(view)).not.toBe(first); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).not.toContain("9.9.9");

    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(2); });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "version", version: "8.8.8" } });
    view.inventory.emit(1, { provider: "codex", version: { state: "version", version: "1.1.1" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("1.1.1"); });
    expect(view.frame()).not.toContain("9.9.9");
    expect(view.frame()).not.toContain("8.8.8");
    expect(view.frame()).toMatch(/Claude\s+checking/);
  });

  it("computes the inventory again every time the screen opens, starting from `checking`", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("0.167.2"); });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(false); });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(2); });
    expect(view.frame()).not.toContain("0.167.2");
    expect(view.frame()).toMatch(/Codex\s+checking/);
  });

  it("shows i inventory in the list's key hints", () => {
    expect(draw({ width: 100 }, [here("Alpha")]).lines().at(-1)).toContain("i inventory");
  });

  it("holds at 80 columns and at small heights: every line fits and the height is used exactly", async () => {
    for (const height of [1, 2, 3, 4, 5, 6, 7, 8, 12]) {
      const view = draw({ height }, [here("Alpha")]);
      await press(view.stdin, "i");
      await vi.waitFor(() => { expect(view.inventory.probe).toHaveBeenCalledOnce(); });
      await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("i back"); });
      expect(view.lines()).toHaveLength(height);
      for (const line of view.lines()) expect([...line].length).toBeLessThanOrEqual(80);
      cleanup();
    }
  });
});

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
