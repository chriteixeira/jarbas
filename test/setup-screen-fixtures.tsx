import { expect, vi } from "vitest";
import { render } from "ink-testing-library";
import type { Provider } from "../src/catalog/catalog.js";
import { SetupScreen } from "../src/tui/screens/setup/setup-screen.js";
import type { SetupScreenProps } from "../src/tui/screens/setup/setup-screen.js";
import { press, pressUntil } from "./tui-fixtures.js";

export const DEFAULTS = { clis: ["claude-code", "codex"] as Provider[], features: ["sync" as const], syncOnStart: true, checkUpdates: true };
const FOUND = new Set<Provider>(["claude-code", "codex"]);

/** The line of an option (it has a checkbox), as `❯ [x] Codex` or `  [ ] Codex`: the panel's border (or the page's indent) and its padding are taken off. */
export const opt = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.includes(label) && /\[[x ]\]/.test(candidate));
  return line === undefined ? "" : line.replace(/^(?:│ | )/, "").replace(/ *│?$/, "");
};

/** The Setup screen over fakes: the first start at 80 by 24, with the lines of the last frame. */
export function draw(props: Partial<SetupScreenProps> = {}) {
  const onSave = vi.fn();
  const onLeave = vi.fn();
  const onQuit = vi.fn();
  const onOpenCreate = vi.fn();
  const onOpenRestore = vi.fn();
  const view = render(<SetupScreen initial={DEFAULTS} installed={FOUND} first height={24} width={80} version="0.0.0" active onSave={onSave} onLeave={onLeave} onOpenCreate={onOpenCreate} onOpenRestore={onOpenRestore} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onSave, onLeave, onOpenCreate, onOpenRestore, onQuit, lines };
}

/** A row of Settings' Backup part by its label, selected or not, with the panel's border (or the page's indent) and its padding taken off, or "". */
const actionRow = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.includes(label));
  return line === undefined ? "" : line.replace(/^(?:│ | )/, "").replace(/ *│?$/, "");
};

/** The Backup part's Restore row. */
export const restoreRow = (view: { lines: () => string[] }): string => actionRow(view, "Restore from a backup");

/** The Backup part's Create row. */
export const createRow = (view: { lines: () => string[] }): string => actionRow(view, "Create a backup");

/** Settings over fakes with the selection moved down onto the Restore row (the last row, so `j` clamps there and is harmless to repeat). */
export async function drawOnRestoreRow(props: Partial<SetupScreenProps> = {}) {
  const view = draw({ first: false, ...props });
  await pressUntil(view.stdin, "j", () => { expect(restoreRow(view)).toBe("❯ Restore from a backup ›"); });
  return view;
}

/** Settings over fakes with the selection on the Create row: down to the last row (harmless to repeat), then one `k`. */
export async function drawOnCreateRow(props: Partial<SetupScreenProps> = {}) {
  const view = await drawOnRestoreRow(props);
  await press(view.stdin, "k");
  await vi.waitFor(() => { expect(createRow(view)).toBe("❯ Create a backup ›"); });
  return view;
}
