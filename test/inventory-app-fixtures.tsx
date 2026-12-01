import { vi, expect } from "vitest";
import { render } from "ink-testing-library";
import type { CatalogEntry } from "../src/catalog/catalog.js";
import type { OpenSession, PrepareOpen } from "../src/launch/open.js";
import type { InventoryProbe, ProbeUpdate } from "../src/inventory/probe.js";
import { App } from "../src/tui/app.js";
import type { TuiData, TuiProps } from "../src/tui/app.js";
import { entry, pressUntil } from "./tui-fixtures.js";

export const FOLDER = "/home/me/project/mirante";

/** An inventory probe that does nothing by itself: the test calls `emit` for the run it wants, as the real checks would. */
export function fakeProbe() {
  const runs: ((update: ProbeUpdate) => void)[] = [];
  const probe = vi.fn<InventoryProbe>(async (onUpdate) => { runs.push(onUpdate); });
  return { probe, runs, emit: (run: number, update: ProbeUpdate): void => { runs[run]?.(update); } };
}

export function draw(props: Partial<TuiProps> = {}, items: CatalogEntry[] = []) {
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
export const selectedRow = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│ > ")) ?? "";

/**
 * Proof that the list takes keys: moves the selection to the other of two rows (Alpha and Beta), writing the key again on every
 * poll until it moved (it clamps at the ends, so repeating is harmless). Ink subscribes a screen's keys in a passive effect that can run after the frame
 * is written, so a key sent right after a screen change can be lost; this is the marker that makes the next key count.
 */
export async function listLive(view: { stdin: { write: (data: string) => void }; lines: () => string[] }): Promise<void> {
  const first = selectedRow(view);
  const key = first.includes("Beta") ? "k" : "j"; // The two rows are Alpha and Beta: go to the other one.
  await pressUntil(view.stdin, key, () => { expect(selectedRow(view)).not.toBe(first); });
}

/**
 * Proof that the Inventory screen takes keys: it has nothing a key can harmlessly change, so a probe update is used. A render
 * that comes after the screen's first commit runs that commit's effects first (React flushes pending passive effects before it
 * renders again), so once the update shows, the screen's key subscription is in place. The update is `installed` for OpenCode.
 */
export async function screenLive(view: { frame: () => string }, update: (value: ProbeUpdate) => void): Promise<void> {
  update({ provider: "opencode", installed: true });
  await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+yes/); });
}

export const here = (title: string, overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title, projectPath: FOLDER, ...overrides });
export const onInventory = (view: { frame: () => string }): boolean => view.frame().includes("Inventory");
