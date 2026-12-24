import { EventEmitter } from "node:events";
import { expect, vi } from "vitest";
import { render as inkRender } from "ink";
import type { ReactElement } from "react";
import type { CatalogEntry } from "../src/catalog/catalog.js";
import type { TuiProps } from "../src/tui/app.js";
import { DETAILS_HEIGHT, MENU_FRAME_LINES } from "../src/tui/lib/layout.js";
import { SPINNER_FRAMES } from "../src/tui/hooks/use-spinner.js";
import type { Layout } from "../src/tui/lib/layout.js";
import type { ScopeStart } from "../src/tui/screens/sessions/scope.js";
import { fakeId } from "./native-ids.js";

let counter = 0;

/**
 * The setup props of an app that was set up before: every CLI and every feature but Show usage limits checked (so no account read starts by
 * itself: a test of those reads passes a setup with `limits`), every CLI found, Check for updates unchecked, and a save that works. An app with
 * these starts on Home, as most tests want. A test of the first start passes `FIRST_START` over them.
 */
export const SAVED_SETUP: Pick<TuiProps, "setup" | "syncOnStart" | "checkUpdates" | "installed" | "saveSetup"> = {
  setup: { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills", "running"] },
  syncOnStart: true,
  checkUpdates: false,
  installed: new Set(["claude-code", "codex", "opencode"]),
  saveSetup: async () => undefined,
};

/** The props the CLI passes on the first start, before any save: no setup, and Check for updates checked (`checkUpdatesShown` with nothing stored). */
export const FIRST_START: Pick<TuiProps, "setup" | "checkUpdates"> = { setup: undefined, checkUpdates: true };

/**
 * The Restore area's backup operations for a test that never opens it: each answers with a failure, and reads or writes nothing. A test of that area
 * passes its own fakes.
 */
export const NO_BACKUP: TuiProps["backup"] = {
  cwd: "/work",
  scan: async () => ({ ok: false, failure: { code: "read-failed", read: { code: "invalid" } } }),
  restore: async () => ({ ok: false, failure: { code: "unknown-project" } }),
  folderExists: async () => false,
  findFolders: async () => new Map(),
  listFolders: async () => [],
};

/**
 * The Create page's operations for a test that never opens it: the checks refuse, and the write writes nothing. A test of that page passes its own fakes.
 */
export const NO_BACKUP_CREATE: TuiProps["backupCreate"] = {
  cwd: "/work",
  now: () => new Date(Date.UTC(2026, 11, 24, 12)),
  check: async () => ({ code: "no-folder" }),
  create: async () => ({ ok: false, failure: { code: "no-folder" } }),
  restorable: ["Claude Code"],
};

/**
 * The probes of an app that reports nothing: the version checks end at once, an area answers `not-checked`, an account read reports nothing, and the
 * backup operations of the Create and Restore pages do nothing. Most tests never open an area.
 */
export const NO_PROBES: Pick<TuiProps, "versions" | "mcp" | "skills" | "accounts" | "backup" | "backupCreate"> = {
  versions: async () => undefined,
  mcp: async () => ({ state: "not-checked" }),
  skills: async () => ({ state: "not-checked" }),
  accounts: async () => undefined,
  backup: NO_BACKUP,
  backupCreate: NO_BACKUP_CREATE,
};

/** A busy status line: any frame of the spinner, then `text`, after the one-column indent. */
export const spinning = (text: string): RegExp => new RegExp(`^ [${SPINNER_FRAMES.join("")}] ${text.replaceAll(".", "\\.")}$`);

/** Turns the event loop a fixed number of times: for what must NOT happen (the negative half of a test, after its positive marker). */
export async function settleLoop(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
}

/** Lines a list layout takes: equal to the height it was made for. */
export function layoutLines(layout: Layout): number {
  return (layout.borders ? 2 : 0) + Number(layout.header) + Number(layout.rule) + layout.rows + (layout.details ? DETAILS_HEIGHT : 0)
    + layout.menuRows + (layout.menuFrame ? MENU_FRAME_LINES : 0) + Number(layout.status) + Number(layout.hints);
}

/**
 * The heights an "every height" screen test draws instead of 0 to 20: every height where a part of the screen appears or goes (without and with the menu
 * open), plus 20. The ones between follow the formula that `layout.test.ts` covers for every height from 0 to 200. Each Ink screen costs about 12 ms.
 */
export const BOUNDARY_HEIGHTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 15, 20] as const;

/** The whole machine, with `/work` as the folder `s` goes back to: the scope most TUI tests draw, so every entry is shown. */
export const GLOBAL_SCOPE: ScopeStart = { folder: "/work", mode: "global" };

/** A valid catalog entry for tests. Every call gets a new id. Pass only the fields the test cares about. */
export function entry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    provider: "claude-code",
    nativeSessionId: fakeId(`session-${counter}`, overrides.provider ?? "claude-code"),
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
const tick = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
export const ARROW_DOWN = "\u001B[B";
export const ARROW_UP = "\u001B[A";
export const RIGHT_ARROW = "\u001B[C";
export const LEFT_ARROW = "\u001B[D";
export const PAGE_DOWN = "\u001B[6~";
export const PAGE_UP = "\u001B[5~";
export const ESCAPE = "\u001B";
export const ENTER = "\r";
export const BACKSPACE = "\u007F";
export const CTRL_C = "\u0003";
export const CTRL_R = "\u0012";
export const CTRL_A = "\u0001";
export const CTRL_Q = "\u0011";
export const ALT_Q = "\u001Bq";
/**
 * Keys as a terminal sends them with the kitty keyboard protocol on ("disambiguate escape codes", the
 * mode the real screen asks for), or through tmux with `extended-keys always` and `extended-keys-format
 * csi-u`. Letters, digits, arrows, page keys, Backspace, and a plain Enter still arrive in their legacy form.
 */
export const KITTY = {
  ctrlEnter: "\u001B[13;5u",
  shiftEnter: "\u001B[13;2u",
  ctrlShiftEnter: "\u001B[13;6u",
  altEnter: "\u001B[13;3u",
  enter: "\u001B[13u",
  escape: "\u001B[27u",
  ctrlC: "\u001B[99;5u",
  ctrlR: "\u001B[114;5u",
  altQ: "\u001B[113;3u",
} as const;

/**
 * Writes `key` and keeps writing it, every poll, until `check` stops throwing. For a key that follows a state change the screen
 * drew (a status text, a menu or screen that opened or closed, the shell becoming free): Ink subscribes a screen's keys in a passive
 * effect, which can run after the frame is written, so a key sent as soon as the frame shows can be lost (deterministic when it is
 * written from inside the commit). Use it only for keys that are harmless to repeat, and with a `check` that is true as soon as one
 * of them was handled, so the key is not written again.
 */
export async function pressUntil(stdin: { write: (data: string) => void }, key: string, check: () => void): Promise<void> {
  await vi.waitFor(() => {
    try {
      check();
    } catch (error) {
      stdin.write(key);
      throw error;
    }
  }, { timeout: 3000, interval: 50 });
}

/**
 * Moves an app that starts on Home into an area with the real key (`1`, the Sessions area, by default) and leaves it ready for the next key:
 * the key is written until the frame is no longer Home's (it is harmless to repeat: Home ignores a key once it is not the screen), and
 * then the tree is rendered again, which makes React run the new screen's pending effects first, so its key subscription is in place. The
 * area's own keys are therefore never lost to a render that has not happened yet. `tree` is the element the view was rendered with.
 */
export async function enterArea(
  view: { stdin: { write: (data: string) => void }; frame: () => string; rerender: (tree: ReactElement) => void }, tree: ReactElement, key = "1",
): Promise<void> {
  const home = view.frame();
  // `pressUntil` with a short poll: every App test pays for this once.
  await vi.waitFor(() => {
    try {
      expect(view.frame()).not.toBe(home);
    } catch (error) {
      view.stdin.write(key);
      throw error;
    }
  }, { timeout: 3000, interval: 10 });
  view.rerender(tree);
}

/**
 * Opens the "Open in" menu of the session list with the real `o` key and leaves it ready for the next key. The frame is written before the menu's
 * passive effects run, and the menu subscribes to keys in one, so a key sent as soon as the frame shows can be lost. A render first flushes the
 * pending effects of the list (so the `o` is not lost after a menu closed or an open ended), and a render after the frame flushes the menu's, so its
 * key subscription is in place. `o` toggles the menu, so it is written once. `shows` is the text the open menu must draw (the jump row, for one).
 * `tree` is the element the view was rendered with.
 */
export async function openMenu(
  view: { stdin: { write: (data: string) => void }; frame: () => string; rerender: (tree: ReactElement) => void; tree: ReactElement }, shows = "Open in",
): Promise<void> {
  view.rerender(view.tree);
  await press(view.stdin, "o");
  await vi.waitFor(() => { expect(view.frame()).toContain(shows); });
  view.rerender(view.tree);
}

/** Writes each key and waits after it, longer after a lone Escape. */
export async function press(stdin: { write: (data: string) => void }, ...keys: string[]): Promise<void> {
  for (const key of keys) {
    stdin.write(key);
    await tick(key === ESCAPE ? 60 : 20);
  }
}

/**
 * ink-testing-library does not expose `waitUntilExit()`, which is the only way to see what an app
 * passed to `exit(value)`. This renders with the same kind of fake streams and returns it. Streams
 * are cast once, here: they implement only what Ink calls. Every write calls its callback, because
 * Ink resolves `waitUntilExit()` from the callback of an empty write after the final frame.
 */
class FakeStdout extends EventEmitter {
  columns = 100;
  frames: string[] = [];
  write = (chunk: string, callback?: () => void): boolean => {
    if (chunk !== "") this.frames.push(chunk);
    callback?.();
    return true;
  };
}

class FakeStdin extends EventEmitter {
  isTTY = true;
  private data: string | null = null;
  write = (data: string): void => {
    this.data = data;
    this.emit("readable");
    this.emit("data", data);
  };
  read = (): string | null => {
    const { data } = this;
    this.data = null;
    return data;
  };
  setEncoding(): void { /* the fake reads strings */ }
  setRawMode(): void { /* no terminal */ }
  resume(): void { /* no terminal */ }
  pause(): void { /* no terminal */ }
  ref(): void { /* no event loop handle */ }
  unref(): void { /* no event loop handle */ }
}

const exiting: { unmount: () => void; cleanup: () => void }[] = [];

/** `interactive` is what the real screen sets (`RENDER_OPTIONS`): only then does Ink hand the terminal over in `suspendTerminal` and draw nothing meanwhile. */
export function renderUntilExit(tree: ReactElement, { interactive = false }: { interactive?: boolean } = {}) {
  const stdout = new FakeStdout();
  const stdin = new FakeStdin();
  const instance = inkRender(tree, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stderr: new FakeStdout() as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    debug: true, exitOnCtrlC: false, patchConsole: false, interactive,
  });
  exiting.push(instance);
  return {
    stdin,
    frames: stdout.frames,
    frame: (): string => stdout.frames.at(-1) ?? "",
    rerender: (next: ReactElement): void => { instance.rerender(next); },
    lastFrame: (): string => stdout.frames.at(-1) ?? "",
    waitUntilExit: (): Promise<unknown> => instance.waitUntilExit(),
  };
}

/** Unmounts every app made by `renderUntilExit`. Call it in `afterEach`. */
export function cleanupUntilExit(): void {
  for (const instance of exiting.splice(0)) {
    instance.unmount();
    instance.cleanup();
  }
}
