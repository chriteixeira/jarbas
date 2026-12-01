import { render } from "ink-testing-library";
import { vi } from "vitest";
import type { CatalogEntry } from "../src/catalog/catalog.js";
import { SessionList } from "../src/tui/session-list.js";
import type { SessionListProps } from "../src/tui/session-list.js";
import { GLOBAL_SCOPE, entry } from "./tui-fixtures.js";

// The session list tests draw the whole machine unless they say otherwise, so the hint for `s` is "scoped".
export const LIST_KEYS = " enter open · o open in · / search · a archived · s scoped · ↑↓ jk move · q quit";
export const LIST_100 = " enter open · o open in · / search · a archived · s scoped · i inventory · ↑↓ jk move · q quit";
export const LIST_103 = " enter open · o open in · / search · a archived · s scoped · i inventory · r sync · ↑↓ jk move · q quit";
export const LIST_LONG = " enter open · o open in · / search · a archived · s scoped · i inventory · r sync · ↑↓ jk pgup pgdn g/G move · q quit";
export const FILTER_KEYS = " enter open · o open in · / search · esc clear · ↑↓ jk move · q quit";
export const SEARCH_KEYS = " enter keep · esc clear · ↑↓ pgup pgdn move";
export const BUSY_KEYS = " ctrl+c quit";

export const HOME = "/home/me";
export const GLOBAL_VIEW = { folder: GLOBAL_SCOPE.folder, global: true };

/** A line without its side borders and their padding, trailing spaces trimmed. Lines without borders are only trimmed. */
export function inside(line: string): string {
  return line.replace(/^│ /, "").replace(/ │$/, "").trimEnd();
}

/** `count` sessions titled "Session 01" and so on, in list order (same time, so ordered by catalog ID). */
export function sessions(count: number): CatalogEntry[] {
  return Array.from({ length: count }, (_, index) => entry({ title: `Session ${String(index + 1).padStart(2, "0")}` }));
}

/** The session list drawn with `vi.fn` callbacks, 3 sessions, 80 by 10, the whole machine. */
export function draw(props: Partial<SessionListProps> = {}) {
  const callbacks = { onOpen: vi.fn(), onOpenMenu: vi.fn(), onOpenAndQuit: vi.fn(), onOpenNewTab: vi.fn(), onInventory: vi.fn(), onReload: vi.fn(), onQuit: vi.fn() };
  const view = render(<SessionList entries={sessions(3)} scope={GLOBAL_VIEW} height={10} width={80} home={HOME} timeZone="UTC" status="" active {...callbacks} {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  /** The lines with the side borders and their padding taken off, and trailing spaces trimmed. */
  const content = (): string[] => lines().map(inside);
  const selected = (): string => content().find((line) => line.startsWith("> ")) ?? "";
  return { ...view, ...callbacks, frame, selected, lines, content };
}
