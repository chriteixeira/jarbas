import path from "node:path";
import { useRef, useState } from "react";
import { Text, useInput } from "ink";
import type { Key } from "ink";
import type { BackupCreate } from "../../../app-types.js";
import { BACKUP_TEXTS, createdSentences, formatSize, sourceLine } from "../../../../backup/texts.js";
import { printable } from "../../../../text.js";
import { ConfirmDialog } from "../../../components/confirm-dialog.js";
import { backupHintItems } from "../../../components/hints.js";
import type { BackupHintState } from "../../../components/hints.js";
import { useLatest } from "../../../hooks/use-latest.js";
import type { RunBackupWork } from "../../../hooks/use-backup-work.js";
import { editTyped } from "../../../lib/typed-text.js";
import { typedPath } from "../../../lib/typed-path.js";
import { areaLayout } from "../area-layout.js";
import type { AreaLayout } from "../area-layout.js";
import { StepPage, fieldRow, pageMargin } from "../step-page.js";
import { afterAgain, afterCheck, afterCreate, afterPassword, firstStep, stepBack } from "./create-steps.js";
import type { AgainStep, CreateStep, DoneStep, FileStep, PasswordStep } from "./create-steps.js";
import { CREATE_OPTIONS, CREATE_TEXTS } from "./create-texts.js";

export interface CreateScreenProps {
  /** The checks and the write of the backup file, and the clock for the name it starts with, injected. */
  create: BackupCreate;
  /** Runs the write busy, with the signal Escape and quit abort (`useBackupWork`). */
  run: RunBackupWork;
  /** The home folder, for a path typed with `~/`. */
  home: string;
  /** The time zone of the day in the name the file step starts with. Defaults to the system zone. */
  timeZone?: string;
  height: number;
  width: number;
  /** False while the shell is busy (the write runs): the page then ignores keys, and Escape (the shell's) cancels the write. */
  active: boolean;
  /** What runs, with the spinner, on the status line. */
  progress?: string;
  /** True while another owner has taken the keys in the same tick. Read at the top of every key. */
  blocked?: () => boolean;
  /** Escape on the file step or on a written backup: back to Settings, which opened it. */
  onClose: () => void;
}

/** What one step draws in the shared page: the line above the rows, the rows, the lines under the panel, the failure, the border's detail, and the hints. */
interface PageShape {
  header: string;
  rows: string[];
  states: string[];
  notice?: string;
  detail?: string;
  hint: BackupHintState;
}

const fileName = (file: string): string => printable(path.basename(file));

/** A step with a field: one row, drawn by `fieldRow`, so `rows` only counts it. */
const inputShape = (header: string, enter: string, notice: string | undefined, detail?: string): PageShape => ({ header, rows: [""], states: [], notice, detail, hint: { kind: "input", enter } });

/** The steps with no field to type into, while the write runs and after it. */
function fileShape(typed: string, file: string, notice?: string): PageShape {
  return { header: CREATE_TEXTS.file, rows: [printable(typed)], states: [], notice, detail: fileName(file), hint: { kind: "result", scroll: false } };
}

function doneShape(step: DoneStep, restorable: readonly string[]): PageShape {
  return {
    header: CREATE_TEXTS.holds, rows: step.summary.sources.map(sourceLine), detail: fileName(step.file), hint: { kind: "result", scroll: false },
    states: [BACKUP_TEXTS.written(formatSize(step.summary.archiveBytes), fileName(step.file)), ...createdSentences(step.summary, restorable)],
  };
}

function shapeOf(step: Exclude<CreateStep, { kind: "confirm" }>, restorable: readonly string[]): PageShape {
  switch (step.kind) {
    case "file": return inputShape(CREATE_TEXTS.askFile, CREATE_TEXTS.enter.file, step.notice);
    case "password": return inputShape(CREATE_TEXTS.askPassword, CREATE_TEXTS.enter.password, step.notice, fileName(step.file));
    case "again": return inputShape(CREATE_TEXTS.askAgain, CREATE_TEXTS.enter.again, undefined, fileName(step.file));
    case "writing": return fileShape(step.typed, step.file);
    case "failed": return fileShape(step.typed, step.file, step.failure);
    case "done": return doneShape(step, restorable);
  }
}

/** The rows in their window: the field of an input step, else the lines of the shape from `top`. */
function rowsOf(step: Exclude<CreateStep, { kind: "confirm" }>, shape: PageShape, layout: AreaLayout, width: number) {
  if (step.kind === "file" || step.kind === "password" || step.kind === "again") return layout.rows > 0 ? [fieldRow(step.value, step.kind !== "file", layout, width)] : [];
  const top = step.kind === "done" ? Math.min(step.top, Math.max(0, shape.rows.length - layout.rows)) : 0;
  return shape.rows.slice(top, top + layout.rows).map((line, offset) => <Text key={top + offset} wrap="truncate">{pageMargin(layout)}{line}</Text>);
}

/**
 * The Create page, opened from Settings: writes a new backup file, as `jarbas backup create` does, in steps that are each a page of the same shape as the
 * Restore page's: the path of the file (it starts with a name for today in the home folder; Enter runs the checks that need no password), the password
 * (never drawn), the password again, the question to close the CLIs first, the write (busy; Escape, the shell's, stops it and nothing is written), and what
 * the backup holds or why nothing was written. Escape goes back one step from the passwords and the question, to the file after a failure, and to Settings
 * from the file step and from a written backup. The passwords live only in this page's state, so leaving it forgets them. It is mounted only while it is the screen.
 */
export function CreateScreen({ create, run, home, timeZone, height, width, active, progress, blocked, onClose }: CreateScreenProps) {
  // The clock is read once, when the page opens.
  const [start] = useState(() => firstStep(create.now(), timeZone));
  const [step, getStep, setStep] = useLatest<CreateStep>(start);
  // True while the typed file is being checked: a second Enter then waits for the answer.
  const pending = useRef(false);

  /** Enter on the file: an empty line is refused at once; the checks then run, and their answer counts only while the step is as it was. */
  async function checkFile(from: FileStep): Promise<void> {
    if (pending.current) return;
    const file = typedPath(from.value, home, create.cwd);
    if (file === undefined) {
      setStep({ ...from, notice: CREATE_TEXTS.noFile });
      return;
    }
    pending.current = true;
    const refused = await create.check(file).finally(() => { pending.current = false; });
    if (getStep() === from) setStep(afterCheck(from, file, refused));
  }

  /** Yes in the question: the write runs busy, with the passwords dropped from the page's state. */
  async function write(): Promise<void> {
    const now = getStep();
    if (now.kind !== "confirm") return;
    const writing = { kind: "writing" as const, typed: now.typed, file: now.file };
    setStep(writing);
    const result = await run("writing", (signal) => create.create(now.file, now.password, signal));
    if (result !== undefined) setStep(afterCreate(writing, result));
  }

  function back(now: CreateStep): void {
    const previous = stepBack(now);
    if (previous === undefined) onClose();
    else setStep(previous);
  }

  function fileKey(now: FileStep, input: string, key: Key): void {
    if (key.escape) back(now);
    else if (key.return) void checkFile(now);
    else setStep({ ...now, value: editTyped(now.value, input, key), notice: undefined });
  }

  function passwordKey(now: PasswordStep | AgainStep, input: string, key: Key): void {
    if (key.escape) back(now);
    else if (key.return) setStep(now.kind === "password" ? afterPassword(now) : afterAgain(now));
    else if (now.kind === "password") setStep({ ...now, value: editTyped(now.value, input, key), notice: undefined });
    else setStep({ ...now, value: editTyped(now.value, input, key) });
  }

  function doneKey(now: DoneStep, input: string, key: Key, rows: number): void {
    const most = Math.max(0, now.summary.sources.length - rows);
    if (key.escape) back(now);
    else if (key.upArrow || input === "k") setStep({ ...now, top: Math.max(0, Math.min(now.top, most) - 1) });
    else if (key.downArrow || input === "j") setStep({ ...now, top: Math.min(most, now.top + 1) });
  }

  const shape = step.kind === "confirm" ? undefined : shapeOf(step, create.restorable);
  const layout = areaLayout(height, width, { rows: shape?.rows.length ?? 0, states: shape?.states.length ?? 0, barRows: 1 });

  useInput((input, key) => {
    // The props only take effect after a render, so a key in the same tick as the one that left this page or started the write (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not page keys (Ctrl+C is the shell's, in App). In a field `q` and the digits are letters.
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    const now = getStep();
    if (now.kind === "file") fileKey(now, input, key);
    else if (now.kind === "password" || now.kind === "again") passwordKey(now, input, key);
    else if (now.kind === "done") doneKey(now, input, key, layout.rows);
    else if (key.escape && now.kind === "failed") back(now);
    // The question has its own keys; while the write runs the shell has them.
  }, { isActive: active });

  if (step.kind === "confirm" || shape === undefined) {
    return (
      <ConfirmDialog
        title={CREATE_TEXTS.title} heading={CREATE_TEXTS.confirm.heading} lines={CREATE_TEXTS.confirm.lines} question={CREATE_TEXTS.confirm.question}
        options={CREATE_OPTIONS} height={height} width={width} active={active} backLabel="back"
        blocked={() => blocked?.() === true || getStep().kind !== "confirm"}
        onChoose={(id) => { if (id === "yes") void write(); else back(getStep()); }}
        onBack={() => { back(getStep()); }}
      />
    );
  }

  const hint: BackupHintState = shape.hint.kind === "result" ? { kind: "result", scroll: shape.rows.length > layout.rows } : shape.hint;
  return (
    <StepPage
      title={CREATE_TEXTS.title} detail={shape.detail} layout={layout} height={height} width={width} header={shape.header} rows={rowsOf(step, shape, layout, width)}
      states={shape.states} hints={backupHintItems(active, hint)} notice={shape.notice} progress={progress}
    />
  );
}
