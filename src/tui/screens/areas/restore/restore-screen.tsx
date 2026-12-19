import path from "node:path";
import { useRef } from "react";
import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import type { BackupRestore } from "../../../app-types.js";
import { longEnoughPassword, BACKUP_TEXTS, projectLine, scanNotes, totalLines } from "../../../../backup/texts.js";
import { cellWidth, fit, printable } from "../../../../text.js";
import { ACCENT_COLOR } from "../../../components/accent.js";
import { ConfirmDialog } from "../../../components/confirm-dialog.js";
import { restoreHintItems } from "../../../components/hints.js";
import type { RestoreHintState } from "../../../components/hints.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../../components/panel.js";
import { ROW_MARK_WIDTH, RowMark } from "../../../components/row-mark.js";
import { ScreenFooter } from "../../../components/screen-footer.js";
import { TextField } from "../../../components/text-field.js";
import { useLatest } from "../../../hooks/use-latest.js";
import type { RunRestoreWork } from "../../../hooks/use-restore-work.js";
import { INDENT } from "../../../lib/indent.js";
import { NOT_FOUND_COLOR } from "../../../lib/row.js";
import { moveSelection } from "../../../lib/selection.js";
import { editTyped } from "../../../lib/typed-text.js";
import { scrollTop } from "../../../lib/window.js";
import { areaLayout } from "../area-layout.js";
import type { AreaLayout } from "../area-layout.js";
import {
  FIRST_STEP, afterRestore, afterScanFailure, asked, backupFile, checkedCount, onButton, openField, projectsStep, rowText, selectionsOf, stepBack, targetFolder, toggled, withTarget,
} from "./restore-steps.js";
import type { FileStep, PasswordStep, ProjectsStep, RestoreStep, ResultStep, TargetField } from "./restore-steps.js";
import { CONFIRM_OPTIONS, RESTORE_TEXTS } from "./restore-texts.js";

export interface RestoreScreenProps {
  /** The scan, the restore, and the folder check, injected. */
  backup: BackupRestore;
  /** Runs a pass busy, with the signal Escape and quit abort (`useRestoreWork`). */
  run: RunRestoreWork;
  /** The home folder, for a path typed with `~/`. */
  home: string;
  height: number;
  width: number;
  /** False while the shell is busy (a pass runs): the page then ignores keys, and Escape (the shell's) cancels the pass. */
  active: boolean;
  /** What runs, with the spinner, on the status line. */
  progress?: string;
  /** True while another owner has taken the keys in the same tick. Read at the top of every key. */
  blocked?: () => boolean;
  /** Escape on the first step: back to Home. */
  onClose: () => void;
}

/** The details the footer would draw: this page has none. */
const NO_DETAILS = { geometry: undefined, scroll: 0 };

/** What one step draws in the shared page: the line above the rows, how many rows, the lines under the panel, the failure, the right of the border, and the hints. */
interface PageShape {
  header: string;
  rows: number;
  states: string[];
  notice?: string;
  right?: string;
  detail?: string;
  hint: RestoreHintState;
}

const fileName = (file: string): string => printable(path.basename(file));

function inputShape(header: string, enter: string, notice: string | undefined, states: string[] = [], detail?: string): PageShape {
  return { header, rows: 1, states, notice, detail, hint: { kind: "input", enter } };
}

function shapeOf(step: RestoreStep): PageShape {
  switch (step.kind) {
    case "file": return inputShape(RESTORE_TEXTS.askFile, RESTORE_TEXTS.enter.file, step.notice);
    case "password": return inputShape(RESTORE_TEXTS.askPassword, RESTORE_TEXTS.enter.password, step.notice, [], fileName(step.file));
    case "projects": {
      const project = step.field === undefined ? undefined : step.scan.projects[step.field.index];
      if (step.field !== undefined) return inputShape(RESTORE_TEXTS.askTarget, RESTORE_TEXTS.enter.target, step.field.notice, [RESTORE_TEXTS.forProject(printable(project?.folder ?? ""))], fileName(step.file));
      const count = step.scan.projects.length;
      return {
        header: RESTORE_TEXTS.pick, rows: count > 0 ? count + 1 : 0, states: scanNotes(step.scan), notice: step.notice, detail: fileName(step.file),
        right: count > 0 ? RESTORE_TEXTS.checked(checkedCount(step), count) : undefined,
        hint: { kind: "projects", selectable: count > 0, button: onButton(step) },
      };
    }
    case "result": return {
      header: RESTORE_TEXTS.results, rows: step.summary.projects.length, states: [...totalLines(step.summary), RESTORE_TEXTS.sync], notice: step.failure,
      detail: fileName(step.back.file), hint: { kind: "result", scroll: false },
    };
  }
}

/** Columns a row has inside the panel, or inside the page's indent when there is no frame. */
const innerWidth = (layout: AreaLayout, width: number): number => Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));

/** One row of the list: the mark of the selected one, the checkbox, the folder with its sessions and size, and the note of a folder that is not here. */
function projectRow(step: ProjectsStep, index: number, room: number, margin: string) {
  const project = step.scan.projects[index];
  if (project === undefined) return null;
  const selected = index === step.selected;
  const pick = step.picks[index] ?? { checked: false };
  const text = rowText(project, pick, step.missing[index] === true, room);
  return (
    <Text key={index} wrap="truncate" inverse={selected}>
      {margin}<RowMark selected={selected} />
      <Text color={pick.checked ? ACCENT_COLOR : undefined}>{pick.checked ? "[x]" : "[ ]"}</Text>
      {` ${text.main}`}
      <Text color={selected ? undefined : NOT_FOUND_COLOR}>{text.note}</Text>
    </Text>
  );
}

/** The row after the last project: a button that restores the checked ones, dim with what to do first while none is checked. */
function restoreRow(step: ProjectsStep, margin: string) {
  const count = checkedCount(step);
  const selected = onButton(step);
  return (
    <Text key="restore" wrap="truncate" inverse={selected}>
      {margin}<RowMark selected={selected} />
      {count > 0
        ? <Text color={ACCENT_COLOR}>{RESTORE_TEXTS.button(count)}</Text>
        : <Text dimColor>{RESTORE_TEXTS.buttonIdle}{RESTORE_TEXTS.buttonIdleNote}</Text>}
    </Text>
  );
}

/** The rows of the list in their scroll window: the projects, then the Restore row, which counts as the last row. */
function projectRows(step: ProjectsStep, layout: AreaLayout, width: number, margin: string) {
  const total = step.scan.projects.length + 1;
  const top = scrollTop(step.top, step.selected, layout.rows, total);
  const room = Math.max(0, innerWidth(layout, width) - ROW_MARK_WIDTH - cellWidth("[x] "));
  return Array.from({ length: Math.max(0, Math.min(layout.rows, total - top)) }, (_, offset) => {
    const index = top + offset;
    return index === total - 1 ? restoreRow(step, margin) : projectRow(step, index, room, margin);
  });
}

/** The result's project lines, in their scroll window. */
function resultRows(step: ResultStep, layout: AreaLayout, margin: string) {
  const top = Math.min(step.top, Math.max(0, step.summary.projects.length - layout.rows));
  return step.summary.projects.slice(top, top + layout.rows).map((project, offset) => (
    <Text key={top + offset} wrap="truncate">{margin}{projectLine(project, printable)}</Text>
  ));
}

/** The one field of an input step: the file, the password (masked), or another folder for a project. */
function fieldRow(step: FileStep | PasswordStep | ProjectsStep, layout: AreaLayout, width: number, margin: string) {
  const value = step.kind === "projects" ? step.field?.value ?? "" : step.value;
  return <TextField key="field" prefix={margin} value={value} masked={step.kind === "password"} width={cellWidth(margin) + innerWidth(layout, width)} />;
}

/**
 * The Restore area: restores the projects the user picks from a Jarbas backup file, in four steps, each a page of the same shape (a green panel with
 * the title, the line that says what to do, and the rows; the lines under it; the status line; the hints): the path of the file, the password (never
 * drawn), the list of the backup's projects (Space or Enter checks one, `e` picks another folder for it, the Restore row under them asks, then restores the checked ones), and what
 * the restore did. The scan and the restore run busy, and Escape (the shell's) cancels them. Escape goes back one step, and Home from the first. The
 * password and the scan live only in this page's state, so leaving it forgets both. It is mounted only while it is the screen.
 */
export function RestoreScreen({ backup, run, home, height, width, active, progress, blocked, onClose }: RestoreScreenProps) {
  const [step, getStep, setStep] = useLatest<RestoreStep>(FIRST_STEP);
  // True while the folder typed for a project is being checked: a second Enter then waits for the answer.
  const checking = useRef(false);
  const base = shapeOf(step);
  const layout = areaLayout(height, width, { rows: base.rows, states: base.states.length, barRows: 1 });
  const shape: PageShape = base.hint.kind === "result" ? { ...base, hint: { kind: "result", scroll: base.rows > layout.rows } } : base;

  async function scan(from: PasswordStep): Promise<void> {
    const outcome = await run("scanning", async (signal) => {
      const result = await backup.scan(from.file, from.value, signal);
      if (!result.ok) return result;
      const missing = await Promise.all(result.scan.projects.map(async (project) => !(await backup.folderExists(project.folder))));
      return signal.aborted ? { ok: false as const, failure: { code: "interrupted" as const } } : { ...result, missing };
    });
    if (outcome === undefined) return;
    setStep(outcome.ok ? projectsStep(from, outcome.scan, outcome.missing) : afterScanFailure(from, outcome.failure));
  }

  /** The list while the confirm dialog is open over it, else undefined. Read by the dialog's keys, so a key in the same tick sees the last change. */
  function confirming(): ProjectsStep | undefined {
    const now = getStep();
    return now.kind === "projects" && now.confirming ? now : undefined;
  }

  /** No, or Escape, in the dialog: back to the list as it was. */
  function closeConfirm(): void {
    const now = confirming();
    if (now !== undefined) setStep({ ...now, confirming: false });
  }

  /** Yes in the dialog: the dialog closes and the checked projects are restored, busy. */
  async function restore(): Promise<void> {
    const now = confirming();
    if (now === undefined) return;
    const from: ProjectsStep = { ...now, confirming: false };
    setStep(from);
    const result = await run("restoring", (signal) => backup.restore({ file: from.file, password: from.password, scan: from.scan, selections: selectionsOf(from) }, signal));
    if (result !== undefined) setStep(afterRestore(from, result));
  }

  /** Enter in the field for another folder: an absolute folder that exists on this machine, else one fixed text and the field stays. */
  async function acceptTarget(from: ProjectsStep, field: TargetField): Promise<void> {
    if (checking.current) return;
    const target = targetFolder(field.value, home);
    if (target === undefined) {
      setStep({ ...from, field: { ...field, notice: RESTORE_TEXTS.badTarget } });
      return;
    }
    checking.current = true;
    const exists = await backup.folderExists(target).finally(() => { checking.current = false; });
    const now = getStep();
    // Typing or Escape while the check ran changed the field: its answer is for a value that is gone.
    if (now.kind !== "projects" || now.field !== field) return;
    setStep(exists ? withTarget(now, field, target) : { ...now, field: { ...field, notice: RESTORE_TEXTS.badTarget } });
  }

  function back(now: RestoreStep): void {
    const previous = stepBack(now);
    if (previous === undefined) onClose();
    else setStep(previous);
  }

  function fileKey(now: FileStep, input: string, key: Key): void {
    if (key.escape) back(now);
    else if (key.return) {
      const file = backupFile(now.value, { cwd: backup.cwd, home });
      setStep(file === undefined ? { ...now, notice: RESTORE_TEXTS.noFile } : { kind: "password", typed: now.value, file, value: "" });
    } else setStep({ ...now, value: editTyped(now.value, input, key), notice: undefined });
  }

  function passwordKey(now: PasswordStep, input: string, key: Key): void {
    if (key.escape) back(now);
    else if (key.return) {
      if (longEnoughPassword(now.value)) void scan(now);
      else setStep({ ...now, notice: BACKUP_TEXTS.tooShort });
    } else setStep({ ...now, value: editTyped(now.value, input, key), notice: undefined });
  }

  function fieldKey(now: ProjectsStep, field: TargetField, input: string, key: Key): void {
    if (key.escape) setStep({ ...now, field: undefined });
    else if (key.return) void acceptTarget(now, field);
    else setStep({ ...now, field: { ...field, value: editTyped(field.value, input, key), notice: undefined } });
  }

  function move(now: ProjectsStep, delta: number): void {
    const count = now.scan.projects.length + 1;
    const selected = moveSelection(now.selected, delta, count);
    setStep({ ...now, selected, top: scrollTop(now.top, selected, layout.rows, count), notice: undefined });
  }

  function listKey(now: ProjectsStep, input: string, key: Key): void {
    const selectable = now.scan.projects.length > 0;
    if (key.escape) back(now);
    else if (!selectable) return;
    else if (key.upArrow || input === "k") move(now, -1);
    else if (key.downArrow || input === "j") move(now, 1);
    else if (input === " " || key.return) setStep(onButton(now) ? asked(now) : toggled(now));
    else if (input === "e" && !onButton(now)) setStep(openField(now, false));
  }

  function resultKey(now: ResultStep, input: string, key: Key): void {
    const most = Math.max(0, now.summary.projects.length - layout.rows);
    if (key.escape) back(now);
    else if (key.upArrow || input === "k") setStep({ ...now, top: Math.max(0, Math.min(now.top, most) - 1) });
    else if (key.downArrow || input === "j") setStep({ ...now, top: Math.min(most, now.top + 1) });
  }

  useInput((input, key) => {
    // The props only take effect after a render, so a key in the same tick as the one that left this page or started a pass (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not page keys (Ctrl+C is the shell's, in App). In a field `q` and the digits are letters.
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    const now = getStep();
    if (now.kind === "file") fileKey(now, input, key);
    else if (now.kind === "password") passwordKey(now, input, key);
    else if (now.kind === "result") resultKey(now, input, key);
    else if (now.confirming) return; // The dialog has the keys.
    else if (now.field !== undefined) fieldKey(now, now.field, input, key);
    else listKey(now, input, key);
  }, { isActive: active });

  if (step.kind === "projects" && step.confirming) {
    return (
      <ConfirmDialog
        title={RESTORE_TEXTS.title} heading={RESTORE_TEXTS.confirm.heading(checkedCount(step))} lines={RESTORE_TEXTS.confirm.lines} question={RESTORE_TEXTS.confirm.question}
        options={CONFIRM_OPTIONS} height={height} width={width} active={active} backLabel="back"
        blocked={() => blocked?.() === true || confirming() === undefined}
        onChoose={(id) => { if (id === "yes") void restore(); else closeConfirm(); }}
        onBack={closeConfirm}
      />
    );
  }

  const margin = layout.framed ? "" : INDENT;
  const header = layout.header && <Text key="header" dimColor wrap="truncate">{margin}{shape.header}</Text>;
  const rows = step.kind === "result"
    ? resultRows(step, layout, margin)
    : step.kind === "projects" && step.field === undefined
      ? projectRows(step, layout, width, margin)
      : layout.rows > 0 ? [fieldRow(step, layout, width, margin)] : [];
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.framed
        ? <Panel title={RESTORE_TEXTS.title} detail={shape.detail} right={shape.right} width={width} rows={Number(layout.header) + layout.rows} framed color={ACCENT_COLOR}>{header}{rows}</Panel>
        : <>
          {layout.title && <Text bold wrap="truncate">{INDENT}{RESTORE_TEXTS.title}</Text>}
          {layout.gap && <Text> </Text>}
          {header}
          {rows}
        </>}
      {shape.states.slice(0, layout.states).map((line, index) => (
        <Text key={index} wrap="truncate">{INDENT}{fit(line, Math.max(0, width - cellWidth(INDENT)), false)}</Text>
      ))}
      <Box flexGrow={1} />
      <ScreenFooter details={NO_DETAILS} item={undefined} width={width} bar={layout.bar} hints={layout.hints} items={restoreHintItems(active, shape.hint)} notice={shape.notice} progress={progress} />
    </Box>
  );
}
