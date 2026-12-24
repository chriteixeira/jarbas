import { useRef } from "react";
import type { ReactElement } from "react";
import { useInput } from "ink";
import { render } from "ink-testing-library";
import { expect, vi } from "vitest";
import type { BackupSummary, CreateFailure, CreateResult, SourceSummary } from "../src/backup/create.js";
import type { BackupCreate } from "../src/tui/app-types.js";
import { useBusy } from "../src/tui/hooks/use-busy.js";
import { useBackupWork } from "../src/tui/hooks/use-backup-work.js";
import { CreateScreen } from "../src/tui/screens/areas/create/create-screen.js";
import { CREATE_TEXTS } from "../src/tui/screens/areas/create/create-texts.js";
import { CWD, HOME, SECRET } from "./restore-fixtures.js";
import { ENTER, enterArea, press, pressUntil } from "./tui-fixtures.js";

/** The day the fake clock says, at noon UTC, and the name the file step starts with in UTC. */
export const TODAY = new Date(Date.UTC(2026, 11, 24, 12));
export const SUGGESTED = "~/jarbas-backup-2026-12-24.jbk";

/** One store's line of a summary. */
export const store = (label: string, files: number, bytes: number, skipped = 0): SourceSummary => ({ label, files, bytes, skipped });

/** A backup of every store, with files in Codex and Jarbas too, so its disclaimer has something to say. */
export const SUMMARY: BackupSummary = {
  sources: [store("Claude Code", 12, 3_400_000, 1), store("Codex", 5, 120_000), store("OpenCode", 0, 0), store("Jarbas", 2, 900)],
  archiveBytes: 3_100_000,
};

/** A backup with files in Claude Code only: no disclaimer. */
export const CLAUDE_ONLY: BackupSummary = { sources: [store("Claude Code", 3, 4000), store("Codex", 0, 0), store("OpenCode", 0, 0), store("Jarbas", 0, 0)], archiveBytes: 2500 };

interface PendingWrite {
  file: string;
  password: string;
  signal: AbortSignal;
  answer: (result: CreateResult) => void;
}

/** What `fakeCreate` is given: the refusal the checks give for a file (none for any other), and whether an aborted write waits for the test. */
interface FakeCreateOptions {
  refused?: Record<string, CreateFailure>;
  holdOnAbort?: boolean;
}

/**
 * The Create page's operations, driven by the test: the checks answer at once (`refused` by file), and a write waits until the test answers it
 * (`writes[n].answer`). An aborted write answers `interrupted` at once, as the real one does, unless `holdOnAbort`: it then waits for the test, as a
 * write still removing its partial file would.
 */
export function fakeCreate({ refused = {}, holdOnAbort = false }: FakeCreateOptions = {}) {
  const writes: PendingWrite[] = [];
  const check = vi.fn<BackupCreate["check"]>(async (file) => refused[file]);
  const create = vi.fn<BackupCreate["create"]>((file, password, signal) => new Promise((resolve) => {
    writes.push({ file, password, signal, answer: resolve });
    if (!holdOnAbort) signal.addEventListener("abort", () => { resolve({ ok: false, failure: { code: "interrupted" } }); }, { once: true });
  }));
  const backupCreate: BackupCreate = { cwd: CWD, now: () => TODAY, check, create, restorable: ["Claude Code"] };
  return { backupCreate, check, create, writes };
}

interface HostProps {
  create: BackupCreate;
  height: number;
  width: number;
  onClose: () => void;
}

/** The page as `App` wires it: the shell's busy state, the work hook, and the shell's Escape, which cancels the write. */
function Host({ create, height, width, onClose }: HostProps) {
  const busy = useBusy(undefined);
  const quitting = useRef(false);
  const work = useBackupWork({ busy, quitting });
  useInput((_input, key) => { if (key.escape) work.cancel(); });
  return (
    <CreateScreen
      create={create} run={work.run} home={HOME} timeZone="UTC" height={height} width={width} active={busy.kind === undefined} progress={busy.text}
      blocked={() => busy.isBusy()} onClose={onClose}
    />
  );
}

/** The Create page alone, over `fakeCreate`, 80 by 24 unless given. `settle` renders again so a page that just changed takes keys. */
export function drawCreate({ height = 24, width = 80, ...options }: { height?: number; width?: number } & Omit<FakeCreateOptions, "holdOnAbort"> = {}) {
  const fake = fakeCreate(options);
  const onClose = vi.fn();
  const tree = <Host create={fake.backupCreate} height={height} width={width} onClose={onClose} />;
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  return { ...view, ...fake, tree, onClose, frame, lines, settle: (): void => { view.rerender(tree); } };
}

/** What the steps below need of a drawn page. */
interface Drawn {
  stdin: { write: (data: string) => void };
  frame: () => string;
  settle: () => void;
}

/** True while the step that `header` names is drawn (its line may be cut on a narrow page, so the start is enough). */
const showing = (view: Drawn, header: string): boolean => view.frame().includes(header.slice(0, 20));

/** From the file step: Enter on the name it holds (or after `typed` replaces it), and waits for the password step, ready for keys. */
export async function acceptFile(view: Drawn, typed?: string): Promise<void> {
  if (typed !== undefined) await press(view.stdin, "\u007F".repeat(SUGGESTED.length), typed);
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(showing(view, CREATE_TEXTS.askPassword)).toBe(true); });
  view.settle();
}

/** From the password step: `first`, Enter, and waits for the second password, ready for keys. */
export async function typeFirst(view: Drawn, first = SECRET): Promise<void> {
  await press(view.stdin, first, ENTER);
  await vi.waitFor(() => { expect(showing(view, CREATE_TEXTS.askAgain)).toBe(true); });
  view.settle();
}

/** From the start: the suggested file, the password twice, and waits for the question, ready for keys. */
export async function openQuestion(view: Drawn): Promise<void> {
  await acceptFile(view);
  await typeFirst(view);
  await press(view.stdin, SECRET, ENTER);
  await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.confirm.question.slice(0, 20)); });
  view.settle();
}

/** From the start: through the question with Yes, and waits for the write to start. */
export async function startWrite(view: Drawn & { writes: PendingWrite[] }): Promise<void> {
  await openQuestion(view);
  await press(view.stdin, "y");
  await vi.waitFor(() => { expect(view.writes).toHaveLength(1); });
}

/** True when any frame ever drawn holds the password. */
export const secretShown = (view: { frames: string[] }): boolean => view.frames.some((frame) => frame.includes(SECRET));

/** The Create page is the screen: its file step is drawn. */
export const onCreate = (view: { frame: () => string }): boolean => view.frame().includes(CREATE_TEXTS.askFile);

/** Settings' Create row is selected: the row's line starts with the selection mark. */
export const onCreateRow = (view: { frame: () => string }): boolean => /^(?:│ | )❯ Create a backup ›/m.test(view.frame());

/**
 * Moves an app on Home onto the Create page with real keys, ready for the next key: `4` into Settings (`enterArea`), `j` down to the last row
 * (harmless to repeat), `k` up to the Create row, and one Enter. The tree is rendered again after the page shows, so its keys count.
 */
export async function enterCreate(
  view: { stdin: { write: (data: string) => void }; frame: () => string; rerender: (tree: ReactElement) => void }, tree: ReactElement,
): Promise<void> {
  await enterArea(view, tree, "4");
  await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ Restore from a backup ›/); });
  await press(view.stdin, "k");
  await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(onCreate(view)).toBe(true); });
  view.rerender(tree);
}
