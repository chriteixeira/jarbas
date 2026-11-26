import type { CatalogEntry } from "../src/catalog/catalog.js";

let counter = 0;

/** A valid catalog entry for tests. Every call gets a new id. Pass only the fields the test cares about. */
export function entry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    provider: "claude-code",
    nativeSessionId: `session-${counter}`,
    projectPath: "/work/app",
    source: "discovered",
    native: { updatedAt: "2026-11-17T10:00:00.000Z" },
    missing: false,
    createdAt: "2026-11-18T12:00:00.000Z",
    updatedAt: "2026-11-18T12:00:00.000Z",
    archived: false,
    ...overrides,
  };
}

/**
 * `press()` only keeps keys in order: it waits a little after every `stdin.write`, longer after a
 * lone Escape (Ink holds it for 20 ms to tell it from the start of a sequence). The wait is not a
 * guarantee that Ink has rendered, so assertions after it must use `vi.waitFor`, never a fixed sleep.
 */
export const tick = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
export const ARROW_DOWN = "\u001B[B";
export const ARROW_UP = "\u001B[A";
export const PAGE_DOWN = "\u001B[6~";
export const PAGE_UP = "\u001B[5~";
export const ESCAPE = "\u001B";
export const ENTER = "\r";
export const BACKSPACE = "\u007F";
export const CTRL_C = "\u0003";
export const CTRL_R = "\u0012";
export const CTRL_A = "\u0001";
export const ALT_Q = "\u001Bq";

/** Writes each key and waits after it, longer after a lone Escape. */
export async function press(stdin: { write: (data: string) => void }, ...keys: string[]): Promise<void> {
  for (const key of keys) {
    stdin.write(key);
    await tick(key === ESCAPE ? 60 : 20);
  }
}
