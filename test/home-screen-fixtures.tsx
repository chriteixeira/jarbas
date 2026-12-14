import { vi } from "vitest";
import { render } from "ink-testing-library";
import type { InventoryRow } from "../src/inventory/rows.js";
import { HomeScreen } from "../src/tui/screens/home/home-screen.js";
import type { HomeScreenProps } from "../src/tui/screens/home/home-screen.js";

export const ROWS: InventoryRow[] = [
  { provider: "claude-code", installed: "yes", version: "2.1.150", sessions: 12, lastUsed: "2026-11-20T08:30:00.000Z" },
  { provider: "codex", installed: "yes", version: "not checked", sessions: 3, lastUsed: "2026-11-18T10:00:00.000Z" },
  { provider: "opencode", installed: "not found", version: "", sessions: 0 },
];
export const SYNC = { kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 0 } as const;

/** The Home screen over fakes: 24 rows, 80 columns, with the lines of the last frame, and a way to draw it again with other props. */
export function draw(props: Partial<HomeScreenProps> = {}) {
  const onOpenArea = vi.fn();
  const onOpenAgent = vi.fn();
  const onReload = vi.fn();
  const onQuit = vi.fn();
  const tree = (more: Partial<HomeScreenProps>) => <HomeScreen rows={ROWS} sessionCount={15} sync={SYNC} height={24} width={80} timeZone="UTC" version="0.0.0" active onOpenArea={onOpenArea} onOpenAgent={onOpenAgent} onReload={onReload} onQuit={onQuit} {...props} {...more} />;
  const view = render(tree({}));
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  /** Draws the screen again with these props changed, the rest as first drawn. */
  const redraw = (more: Partial<HomeScreenProps>): void => { view.rerender(tree(more)); };
  return { ...view, onOpenArea, onOpenAgent, onReload, onQuit, lines, redraw };
}
