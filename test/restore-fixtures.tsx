import { useRef } from "react";
import { useInput } from "ink";
import { render } from "ink-testing-library";
import { expect, vi } from "vitest";
import type { RestoreResult, RestoreSummary, ProjectRestore } from "../src/backup/restore.js";
import type { BackupProject, BackupScan, ScanResult } from "../src/backup/scan.js";
import type { FoundFolders } from "../src/backup/find-folders.js";
import type { BackupRestore, RestoreRequest } from "../src/tui/app-types.js";
import { useBusy } from "../src/tui/hooks/use-busy.js";
import { useRestoreWork } from "../src/tui/hooks/use-restore-work.js";
import { RestoreScreen } from "../src/tui/screens/areas/restore/restore-screen.js";
import { RESTORE_TEXTS } from "../src/tui/screens/areas/restore/restore-texts.js";
import { BUSY_TEXTS } from "../src/tui/lib/status-texts.js";
import type { ReactElement } from "react";
import { ENTER, enterArea, press, pressUntil } from "./tui-fixtures.js";

/** The password the tests type. It must never show in a frame. */
export const SECRET = "hunter2-very-secret";
export const HOME = "/home/me";
export const CWD = "/work";

/** A project as the scan reports it. */
export function project(folder: string, overrides: Partial<BackupProject> = {}): BackupProject {
  return { source: "claude-code", label: "Claude Code", key: folder.replaceAll("/", "-"), folder, sessions: 2, bytes: 1500, ...overrides };
}

/** A scan with these projects, and by default nothing more. */
export function scanOf(projects: BackupProject[], more: Partial<Omit<BackupScan, "projects">> = {}): BackupScan {
  return { projects, noFolder: 0, notRestorable: [], restorable: ["Claude Code"], ...more };
}

/** What a restore did for one project: `files` restored of `bytes`, with nothing there before and nothing skipped unless given. */
export function restored(item: BackupProject, overrides: Partial<ProjectRestore> = {}): ProjectRestore {
  return { source: item.source, label: item.label, folder: item.folder, target: item.folder, files: 3, bytes: 1200, existing: 0, skipped: 0, ...overrides };
}

export function summaryOf(projects: ProjectRestore[]): RestoreSummary {
  const sum = (field: "files" | "bytes" | "existing" | "skipped"): number => projects.reduce((total, item) => total + item[field], 0);
  return { projects, files: sum("files"), bytes: sum("bytes"), existing: sum("existing"), skipped: sum("skipped") };
}

interface PendingScan {
  file: string;
  password: string;
  signal: AbortSignal;
  answer: (result: ScanResult) => void;
}

interface PendingSearch {
  names: readonly string[];
  signal: AbortSignal;
  answer: (found: FoundFolders) => void;
}

interface PendingRestore {
  request: RestoreRequest;
  signal: AbortSignal;
  answer: (result: RestoreResult) => void;
}

/** What `fakeBackup` is given: the folders that exist, the folder names in each folder Tab lists, and how a stopped restore answers. */
interface FakeBackupOptions {
  existing?: string[];
  folders?: Record<string, string[]>;
  stopped?: RestoreSummary;
  holdOnAbort?: boolean;
}

/**
 * The Restore area's operations, driven by the test: a scan, a folder search, or a restore waits until the test answers it (`scans[n].answer`). An
 * aborted scan answers `interrupted` at once, an aborted search nothing found; an aborted restore answers `interrupted` with `stopped` as its summary,
 * as the real one does, unless `holdOnAbort`: it then waits for the test, as a restore still removing its temporary file would. `existing` are the
 * folders that exist, and `folders` the folder names Tab finds in a folder (none in any other).
 */
export function fakeBackup({ existing = [], folders = {}, stopped, holdOnAbort = false }: FakeBackupOptions = {}) {
  const scans: PendingScan[] = [];
  const searches: PendingSearch[] = [];
  const restores: PendingRestore[] = [];
  const scan = vi.fn<BackupRestore["scan"]>((file, password, signal) => new Promise((resolve) => {
    scans.push({ file, password, signal, answer: resolve });
    signal.addEventListener("abort", () => { resolve({ ok: false, failure: { code: "interrupted" } }); }, { once: true });
  }));
  const restore = vi.fn<BackupRestore["restore"]>((request, signal) => new Promise((resolve) => {
    restores.push({ request, signal, answer: resolve });
    if (!holdOnAbort) signal.addEventListener("abort", () => { resolve({ ok: false, failure: { code: "interrupted" }, summary: stopped ?? summaryOf([]) }); }, { once: true });
  }));
  const folderExists = vi.fn<BackupRestore["folderExists"]>(async (folder) => existing.includes(folder));
  const findFolders = vi.fn<BackupRestore["findFolders"]>((names, signal) => new Promise((resolve) => {
    searches.push({ names, signal, answer: resolve });
    signal.addEventListener("abort", () => { resolve(new Map()); }, { once: true });
  }));
  const listFolders = vi.fn<BackupRestore["listFolders"]>(async (parent) => folders[parent] ?? []);
  const backup: BackupRestore = { cwd: CWD, scan, restore, folderExists, findFolders, listFolders };
  return { backup, scan, restore, folderExists, findFolders, listFolders, scans, searches, restores };
}

interface HostProps {
  backup: BackupRestore;
  height: number;
  width: number;
  onClose: () => void;
}

/** The page as `App` wires it: the shell's busy state, the work hook, and the shell's Escape, which cancels a pass. */
function Host({ backup, height, width, onClose }: HostProps) {
  const busy = useBusy(undefined);
  const quitting = useRef(false);
  const work = useRestoreWork({ busy, quitting });
  useInput((_input, key) => { if (key.escape) work.cancel(); });
  return (
    <RestoreScreen
      backup={backup} run={work.run} home={HOME} height={height} width={width} active={busy.kind === undefined} progress={busy.text}
      blocked={() => busy.isBusy()} onClose={onClose}
    />
  );
}

/** The Restore page alone, over `fakeBackup`, 80 by 24 unless given. `settle` renders again so a page that just changed takes keys. */
export function drawRestore({ height = 24, width = 80, ...options }: { height?: number; width?: number } & Omit<FakeBackupOptions, "holdOnAbort"> = {}) {
  const fake = fakeBackup(options);
  const onClose = vi.fn();
  const tree = <Host backup={fake.backup} height={height} width={width} onClose={onClose} />;
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  return { ...view, ...fake, tree, onClose, frame, lines, settle: (): void => { view.rerender(tree); } };
}

/** What the steps below need of a drawn page: its keys, its frames, and the scans the test answers. */
interface Drawn {
  stdin: { write: (data: string) => void };
  frame: () => string;
  settle: () => void;
  scans: { answer: (result: ScanResult) => void }[];
}

/** Types the file and Enter, and waits for the password step, ready for keys. */
export async function typeFile(view: Drawn, typed = "b.jbk"): Promise<void> {
  await press(view.stdin, typed, ENTER);
  await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.askPassword); });
  view.settle();
}

/** From the password step: pastes the password, Enter, and answers the scan with `result`. */
export async function scanWith(view: Drawn, result: ScanResult): Promise<void> {
  const before = view.scans.length;
  await press(view.stdin, SECRET, ENTER);
  await vi.waitFor(() => { expect(view.scans.length).toBe(before + 1); });
  view.scans.at(-1)?.answer(result);
}

/** True while the question whether to look for the folders is drawn (its question may be cut on a narrow page, its Yes is not). */
export const asking = (view: { frame: () => string }): boolean => view.frame().includes(RESTORE_TEXTS.search.question) || /❯ Yes +No/.test(view.frame());

/**
 * From the start: the file, the password, and a scan with `scan`; waits for the list and leaves it ready for keys. When a folder is not on this
 * machine the question whether to look for the folders comes first: it is answered No, unless `ask` leaves it open, ready for keys.
 */
export async function openList(view: Drawn, scan: BackupScan, { ask = false }: { ask?: boolean } = {}): Promise<void> {
  await typeFile(view);
  await scanWith(view, { ok: true, scan });
  // The line under the title is cut on a narrow page and not drawn for an empty list: the read has ended and the password step is gone.
  await vi.waitFor(() => {
    expect(view.frame()).not.toContain(BUSY_TEXTS.scanning);
    expect(view.frame()).not.toContain(RESTORE_TEXTS.askPassword);
  });
  view.settle();
  if (ask || !asking(view)) return;
  await press(view.stdin, "n");
  await vi.waitFor(() => { expect(asking(view)).toBe(false); });
  view.settle();
}

/** From the open question: Yes, then the search answered with `found` (name to folders); waits for the list, ready for keys. */
export async function searchWith(view: Drawn & { searches: { answer: (found: FoundFolders) => void }[] }, found: Record<string, string[]>): Promise<void> {
  const before = view.searches.length;
  await press(view.stdin, "y");
  await vi.waitFor(() => { expect(view.searches.length).toBe(before + 1); });
  view.searches.at(-1)?.answer(new Map(Object.entries(found)));
  await vi.waitFor(() => {
    expect(view.frame()).not.toContain(BUSY_TEXTS.searching);
    expect(asking(view)).toBe(false);
  });
  view.settle();
}

/** True when any frame ever drawn holds the password. */
export const secretShown = (view: { frames: string[] }): boolean => view.frames.some((frame) => frame.includes(SECRET));

/** Two projects: one whose folder is on this machine, and one whose folder is not. */
export const APP = project("/work/app");
export const GONE = project("/old/place", { sessions: 1, bytes: 2_500_000 });
/** Their scan, with two projects that have no readable folder, a store that cannot be restored, and one with no files (not named). */
export const TWO = scanOf([APP, GONE], { noFolder: 2, notRestorable: [{ label: "Codex", files: 3, bytes: 4000, skipped: 0 }, { label: "OpenCode", files: 0, bytes: 0, skipped: 0 }] });

/** `count` blank lines of a frame. */
export const blank = (count: number): string[] => Array.from({ length: count }, () => "");

/** The list over `TWO`, with `/work/app` and `/work/new` on this machine, ready for keys. */
export async function drawList(options: Parameters<typeof drawRestore>[0] = {}) {
  const view = drawRestore({ existing: ["/work/app", "/work/new"], ...options });
  await openList(view, TWO);
  return view;
}

/** From the list: moves down to the Restore button, presses Enter on it, and waits for the confirm dialog, ready for keys. */
export async function openConfirm(view: Drawn): Promise<void> {
  await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ \[ Restore/); });
  view.settle();
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.confirm.question); });
  view.settle();
}

/** The Restore page is the screen: its file step is drawn. */
export const onRestore = (view: { frame: () => string }): boolean => view.frame().includes(RESTORE_TEXTS.askFile);

/** Settings' Restore row is selected: the row's line starts with the selection mark. */
export const onRestoreRow = (view: { frame: () => string }): boolean => /^(?:│ | )❯ Restore from a backup\.\.\. ›/m.test(view.frame());

/**
 * Moves an app on Home onto the Restore page with real keys, ready for the next key: `4` into Settings (`enterArea`), `j` down to its Restore row
 * (the last row, so `j` clamps there and is harmless to repeat), and one Enter. The tree is rendered again after the page shows, so its keys count.
 */
export async function enterRestore(
  view: { stdin: { write: (data: string) => void }; frame: () => string; rerender: (tree: ReactElement) => void }, tree: ReactElement,
): Promise<void> {
  await enterArea(view, tree, "4");
  await pressUntil(view.stdin, "j", () => { expect(onRestoreRow(view)).toBe(true); });
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
  view.rerender(tree);
}
