import path from "node:path";
import { useRef } from "react";
import { Box, Text, useInput } from "ink";
import type { Key } from "ink";
import type { BackupRestore } from "../../../app-types.js";
import { longEnoughPassword, BACKUP_TEXTS, projectLine, scanStatus, totalLines } from "../../../../backup/texts.js";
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
import { completedFolder, completionPlace } from "./folder-completion.js";
import { FolderDialog } from "./folder-dialog.js";
import { folderDialogLayout } from "./folder-dialog-layout.js";
import { learnedChecks, needsFolder, wantedNames, withFound, withLearned } from "./restore-found.js";
import type { FolderCheck } from "./restore-found.js";
import {
  FIRST_STEP, afterRestore, afterScanFailure, asked, backupFile, canSearch, checkedCount, chosen, folderBack, folderChoices, onButton, openFolder, projectsStep,
  rowText, selectableCount, selectionsOf, stepBack, targetFolder, toggled, withTarget,
} from "./restore-steps.js";
import type {
  FileStep, FolderChoice, FolderDialog as FolderDialogState, FolderField, PasswordStep, ProjectsDialog, ProjectsStep, RestoreStep, ResultStep,
} from "./restore-steps.js";
import { CONFIRM_OPTIONS, RESTORE_TEXTS } from "./restore-texts.js";

export interface RestoreScreenProps {
  /** The scan, the restore, the folder check, the folder search, and the folder listing, injected. */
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
  /** Escape on the file step or on the project list: back to Settings, which opened it. */
  onClose: () => void;
}

/** The details the footer would draw: this page has none. */
const NO_DETAILS = { geometry: undefined, scroll: 0 };

/**
 * What one step draws in the shared page: the line above the rows, how many rows, the lines under the panel, the Restore button's count when it is
 * there, the failure, the status line's resting text, the right of the border, and the hints.
 */
interface PageShape {
  header: string;
  rows: number;
  states: string[];
  button?: number;
  notice?: string;
  resting?: string;
  right?: string;
  detail?: string;
  hint: RestoreHintState;
}

const fileName = (file: string): string => printable(path.basename(file));

function inputShape(header: string, enter: string, notice: string | undefined, detail?: string): PageShape {
  return { header, rows: 1, states: [], notice, detail, hint: { kind: "input", enter } };
}

function projectsShape(step: ProjectsStep): PageShape {
  const count = step.scan.projects.length;
  const checked = checkedCount(step);
  return {
    header: RESTORE_TEXTS.pick, rows: count, states: count === 0 ? [BACKUP_TEXTS.list.none] : [], button: checked > 0 ? checked : undefined,
    notice: step.notice, resting: scanStatus(step.scan) || undefined, detail: fileName(step.file), right: count > 0 ? RESTORE_TEXTS.checked(checked, count) : undefined,
    hint: { kind: "projects", selectable: count > 0, button: onButton(step), find: canSearch(step) ? RESTORE_TEXTS.find : undefined },
  };
}

function shapeOf(step: RestoreStep): PageShape {
  switch (step.kind) {
    case "file": return inputShape(RESTORE_TEXTS.askFile, RESTORE_TEXTS.enter.file, step.notice);
    case "password": return inputShape(RESTORE_TEXTS.askPassword, RESTORE_TEXTS.enter.password, step.notice, fileName(step.file));
    case "projects": return projectsShape(step);
    case "result": return {
      header: RESTORE_TEXTS.results, rows: step.summary.projects.length, states: [...totalLines(step.summary), RESTORE_TEXTS.sync], notice: step.failure,
      detail: fileName(step.back.file), hint: { kind: "result", scroll: false },
    };
  }
}

/** Columns a row has inside the panel, or inside the page's indent when there is no frame. */
const innerWidth = (layout: AreaLayout, width: number): number => Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));

/** One row of the list: the mark of the selected one, the checkbox, the folder with its sessions and size, and the note on its folder. */
function projectRow(step: ProjectsStep, index: number, room: number, margin: string) {
  const project = step.scan.projects[index];
  if (project === undefined) return null;
  const selected = index === step.selected;
  const pick = step.picks[index] ?? { checked: false };
  const text = rowText(project, pick, step.missing[index] === true, step.found[index]?.length ?? 0, room);
  return (
    <Text key={index} wrap="truncate" inverse={selected}>
      {margin}<RowMark selected={selected} />
      <Text color={pick.checked ? ACCENT_COLOR : undefined}>{pick.checked ? "[x]" : "[ ]"}</Text>
      {` ${text.main}`}
      <Text color={selected || text.quiet ? undefined : NOT_FOUND_COLOR} dimColor={!selected && text.quiet}>{text.note}</Text>
    </Text>
  );
}

/** The project rows in their scroll window, which keeps the last project in view while the selection is on the button under them. */
function projectRows(step: ProjectsStep, layout: AreaLayout, width: number, margin: string) {
  const total = step.scan.projects.length;
  const top = scrollTop(step.top, Math.min(step.selected, total - 1), layout.rows, total);
  const room = Math.max(0, innerWidth(layout, width) - ROW_MARK_WIDTH - cellWidth("[x] "));
  return Array.from({ length: Math.max(0, Math.min(layout.rows, total - top)) }, (_, offset) => projectRow(step, top + offset, room, margin));
}

/** The Restore button under the panel, in the Jarbas green, marked and inverse while it has the focus. Lined up with the rows' marks. */
function restoreButton(count: number, selected: boolean, framed: boolean) {
  return (
    <Text key="button" wrap="truncate">
      {framed ? " ".repeat(2) : INDENT}
      <Text inverse={selected}><RowMark selected={selected} /><Text color={ACCENT_COLOR}>{RESTORE_TEXTS.button(count)}</Text></Text>
    </Text>
  );
}

/** The result's project lines, in their scroll window. */
function resultRows(step: ResultStep, layout: AreaLayout, margin: string) {
  const top = Math.min(step.top, Math.max(0, step.summary.projects.length - layout.rows));
  return step.summary.projects.slice(top, top + layout.rows).map((project, offset) => (
    <Text key={top + offset} wrap="truncate">{margin}{projectLine(project, printable)}</Text>
  ));
}

/** The one field of an input step: the file, or the password (masked). */
function fieldRow(step: FileStep | PasswordStep, layout: AreaLayout, width: number, margin: string) {
  return <TextField key="field" prefix={margin} value={step.value} masked={step.kind === "password"} width={cellWidth(margin) + innerWidth(layout, width)} />;
}

/** A line of the folder dialog as it reads. */
function choiceLabel(choice: FolderChoice): string {
  if (choice.kind === "found") return printable(choice.folder);
  return choice.kind === "keep" ? RESTORE_TEXTS.keepOriginal : RESTORE_TEXTS.typeAnother;
}

/**
 * The Restore page, opened from Settings: restores the projects the user picks from a Jarbas backup file, in four steps, each a page of the same shape (a green panel with
 * the title, the line that says what to do, and the rows; the lines under it; the status line; the hints): the path of the file, the password (never
 * drawn), the list of the backup's projects, and what the restore did. When a project's folder is not on this machine the list first asks whether to
 * look for the folders (`f` asks again). On the list Space or Enter checks a project, `e` opens its folder dialog, and the Restore button under the
 * list asks, then restores the checked ones. The scan, the search, and the restore run busy, and Escape (the shell's) cancels them. Escape goes back
 * from the password and the result, and to Settings from the file step and from the list. The password and the scan live only in this page's state, so leaving it forgets both. It is mounted only while
 * it is the screen.
 */
export function RestoreScreen({ backup, run, home, height, width, active, progress, blocked, onClose }: RestoreScreenProps) {
  const [step, getStep, setStep] = useLatest<RestoreStep>(FIRST_STEP);
  // True while the folder typed for a project is being checked, or listed for Tab: a second Enter or Tab then waits for the answer.
  const pending = useRef(false);
  const base = shapeOf(step);
  const layout = areaLayout(height, width, { rows: base.rows, states: base.states.length + Number(base.button !== undefined), barRows: 1 });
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

  /** The folders of `checks` that exist on this machine. */
  async function existing(checks: readonly FolderCheck[]): Promise<FolderCheck[]> {
    return (await Promise.all(checks.map(async (check) => ((await backup.folderExists(check.folder)) ? [check] : [])))).flat();
  }

  /** The list while `kind` is the dialog open over it, else undefined. Read by the dialogs' keys, so a key in the same tick sees the last change. */
  function withDialog(kind: ProjectsDialog["kind"]): ProjectsStep | undefined {
    const now = getStep();
    return now.kind === "projects" && now.dialog?.kind === kind ? now : undefined;
  }

  /** No, or Escape, in a question: back to the list as it was. */
  function closeDialog(kind: ProjectsDialog["kind"]): void {
    const now = withDialog(kind);
    if (now !== undefined) setStep({ ...now, dialog: undefined });
  }

  /**
   * Yes to the question: the folders are looked for, busy, and each project that needs one gets what was found and, when one is plainly the best, that
   * folder; then the parent change each match shows is tried on the others. Escape stops it, and the list stays as it was.
   */
  async function search(): Promise<void> {
    const now = withDialog("ask");
    if (now === undefined) return;
    const from: ProjectsStep = { ...now, dialog: undefined };
    setStep(from);
    const next = await run("searching", async (signal) => {
      const found = await backup.findFolders(wantedNames(from), signal);
      if (signal.aborted) return undefined;
      const searched = withFound(from, found);
      const learned = await existing(learnedChecks(searched));
      return signal.aborted ? undefined : withLearned(searched, learned);
    });
    if (next !== undefined) setStep(next);
  }

  /** After the user gave a project a folder: the parent change it shows is tried on the projects that still need one. Late answers only fill those. */
  async function learnFrom(given: ProjectsStep): Promise<void> {
    const checks = learnedChecks(given);
    if (checks.length === 0) return;
    const learned = await existing(checks);
    const now = getStep();
    if (now.kind === "projects" && now.scan === given.scan) setStep(withLearned(now, learned));
  }

  /** The list with a folder given, and the parent change it shows tried on the others. */
  function given(next: ProjectsStep): void {
    setStep(next);
    void learnFrom(next);
  }

  /** Yes in the confirm dialog: the dialog closes and the checked projects are restored, busy. */
  async function restore(): Promise<void> {
    const now = withDialog("confirm");
    if (now === undefined) return;
    const from: ProjectsStep = { ...now, dialog: undefined };
    setStep(from);
    const result = await run("restoring", (signal) => backup.restore({ file: from.file, password: from.password, scan: from.scan, selections: selectionsOf(from) }, signal));
    if (result !== undefined) setStep(afterRestore(from, result));
  }

  /** The typed folder, as it is now, while the dialog it belongs to is still open on it. */
  function stillTyped(field: FolderField): (ProjectsStep & { dialog: FolderDialogState }) | undefined {
    const now = getStep();
    return now.kind === "projects" && now.dialog?.kind === "folder" && now.dialog.field === field ? { ...now, dialog: now.dialog } : undefined;
  }

  /** Enter in the typed folder: an absolute folder that exists on this machine, else one fixed text and the line stays. */
  async function acceptTarget(from: ProjectsStep, dialog: FolderDialogState, field: FolderField): Promise<void> {
    if (pending.current) return;
    const target = targetFolder(field.value, home);
    if (target === undefined) {
      setStep({ ...from, dialog: { ...dialog, field: { ...field, notice: RESTORE_TEXTS.badTarget } } });
      return;
    }
    pending.current = true;
    const exists = await backup.folderExists(target).finally(() => { pending.current = false; });
    // Typing or Escape while the check ran changed the field: its answer is for a value that is gone.
    const now = stillTyped(field);
    if (now === undefined) return;
    if (exists) given(withTarget(now, now.dialog, target));
    else setStep({ ...now, dialog: { ...now.dialog, field: { ...field, notice: RESTORE_TEXTS.badTarget } } });
  }

  /** Tab in the typed folder: lists the one folder it names up to its last `/`, and adds what the folder names there agree on. */
  async function complete(field: FolderField): Promise<void> {
    const place = completionPlace(field.value, home);
    if (place === undefined || pending.current) return;
    pending.current = true;
    const names = await backup.listFolders(place.parent).finally(() => { pending.current = false; });
    const now = stillTyped(field);
    if (now !== undefined) setStep({ ...now, dialog: { ...now.dialog, field: { value: completedFolder(field.value, place.part, names) } } });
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

  function fieldKey(now: ProjectsStep, dialog: FolderDialogState, field: FolderField, input: string, key: Key): void {
    if (key.escape) setStep(folderBack(now, dialog));
    else if (key.return) void acceptTarget(now, dialog, field);
    else if (key.tab) { if (!key.shift) void complete(field); }
    else setStep({ ...now, dialog: { ...dialog, field: { ...field, value: editTyped(field.value, input, key), notice: undefined } } });
  }

  function choiceKey(now: ProjectsStep, dialog: FolderDialogState, input: string, key: Key): void {
    const count = folderChoices(now, dialog.index).length;
    const move = (delta: number): void => {
      const choice = moveSelection(dialog.choice, delta, count);
      const rows = folderDialogLayout(height, width, { rows: count, notice: false }).rows;
      setStep({ ...now, dialog: { ...dialog, choice, top: scrollTop(dialog.top, choice, rows, count) } });
    };
    if (key.escape) setStep(folderBack(now, dialog));
    else if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
    else if (input === " " || key.return) {
      const next = chosen(now, dialog);
      if (next.dialog === undefined) given(next);
      else setStep(next);
    }
  }

  function move(now: ProjectsStep, delta: number): void {
    const total = now.scan.projects.length;
    const selected = moveSelection(now.selected, delta, selectableCount(now));
    setStep({ ...now, selected, top: scrollTop(now.top, Math.min(selected, total - 1), layout.rows, total), notice: undefined });
  }

  function listKey(now: ProjectsStep, input: string, key: Key): void {
    const selectable = now.scan.projects.length > 0;
    if (key.escape) back(now);
    else if (!selectable) return;
    else if (key.upArrow || input === "k") move(now, -1);
    else if (key.downArrow || input === "j") move(now, 1);
    else if (input === " " || key.return) setStep(onButton(now) ? asked(now) : toggled(now));
    else if (input === "e" && !onButton(now)) setStep(openFolder(now, false));
    else if (input === "f" && canSearch(now)) setStep({ ...now, dialog: { kind: "ask" }, notice: undefined });
    else if (now.notice !== undefined) setStep({ ...now, notice: undefined });
  }

  function resultKey(now: ResultStep, input: string, key: Key): void {
    const most = Math.max(0, now.summary.projects.length - layout.rows);
    if (key.escape) back(now);
    else if (key.upArrow || input === "k") setStep({ ...now, top: Math.max(0, Math.min(now.top, most) - 1) });
    else if (key.downArrow || input === "j") setStep({ ...now, top: Math.min(most, now.top + 1) });
  }

  function projectsKey(now: ProjectsStep, input: string, key: Key): void {
    const dialog = now.dialog;
    if (dialog === undefined) listKey(now, input, key);
    else if (dialog.kind !== "folder") return; // The question and the confirm dialog have the keys.
    else if (dialog.field !== undefined) fieldKey(now, dialog, dialog.field, input, key);
    else choiceKey(now, dialog, input, key);
  }

  useInput((input, key) => {
    // The props only take effect after a render, so a key in the same tick as the one that left this page or started a pass (`blocked`) still
    // reaches this handler. Ctrl and Alt combinations are not page keys (Ctrl+C is the shell's, in App). In a field `q` and the digits are letters.
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    const now = getStep();
    if (now.kind === "file") fileKey(now, input, key);
    else if (now.kind === "password") passwordKey(now, input, key);
    else if (now.kind === "result") resultKey(now, input, key);
    else projectsKey(now, input, key);
  }, { isActive: active });

  if (step.kind === "projects" && step.dialog?.kind === "ask") {
    const count = step.scan.projects.filter((_, index) => needsFolder(step, index)).length;
    return (
      <ConfirmDialog
        title={RESTORE_TEXTS.title} heading={RESTORE_TEXTS.search.heading(count)} lines={RESTORE_TEXTS.search.lines} question={RESTORE_TEXTS.search.question}
        options={CONFIRM_OPTIONS} height={height} width={width} active={active} backLabel="back"
        blocked={() => blocked?.() === true || withDialog("ask") === undefined}
        onChoose={(id) => { if (id === "yes") void search(); else closeDialog("ask"); }}
        onBack={() => { closeDialog("ask"); }}
      />
    );
  }

  if (step.kind === "projects" && step.dialog?.kind === "confirm") {
    return (
      <ConfirmDialog
        title={RESTORE_TEXTS.title} heading={RESTORE_TEXTS.confirm.heading(checkedCount(step))} lines={RESTORE_TEXTS.confirm.lines} question={RESTORE_TEXTS.confirm.question}
        options={CONFIRM_OPTIONS} height={height} width={width} active={active} backLabel="back"
        blocked={() => blocked?.() === true || withDialog("confirm") === undefined}
        onChoose={(id) => { if (id === "yes") void restore(); else closeDialog("confirm"); }}
        onBack={() => { closeDialog("confirm"); }}
      />
    );
  }

  if (step.kind === "projects" && step.dialog?.kind === "folder") {
    const dialog = step.dialog;
    const choices = folderChoices(step, dialog.index);
    const hint: RestoreHintState = dialog.field === undefined
      ? { kind: "choices", enter: RESTORE_TEXTS.enter.choose }
      : { kind: "input", enter: RESTORE_TEXTS.enter.target, complete: RESTORE_TEXTS.complete };
    return (
      <FolderDialog
        title={RESTORE_TEXTS.title} folder={printable(step.scan.projects[dialog.index]?.folder ?? "")} intro={RESTORE_TEXTS.intoFolder} lines={choices.map(choiceLabel)}
        selected={dialog.field === undefined ? dialog.choice : choices.length - 1} top={dialog.top} field={dialog.field?.value} notice={dialog.field?.notice}
        hints={restoreHintItems(active, hint)} height={height} width={width}
      />
    );
  }

  const margin = layout.framed ? "" : INDENT;
  const header = layout.header && <Text key="header" dimColor wrap="truncate">{margin}{shape.header}</Text>;
  const rows = step.kind === "result"
    ? resultRows(step, layout, margin)
    : step.kind === "projects"
      ? projectRows(step, layout, width, margin)
      : layout.rows > 0 ? [fieldRow(step, layout, width, margin)] : [];
  const resting = shape.resting === undefined ? undefined : { label: RESTORE_TEXTS.title, texts: { short: shape.resting, details: [] } };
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
      {shape.button !== undefined && layout.states > 0 && restoreButton(shape.button, step.kind === "projects" && onButton(step), layout.framed)}
      {shape.states.slice(0, layout.states).map((line, index) => (
        <Text key={index} wrap="truncate">{INDENT}{fit(line, Math.max(0, width - cellWidth(INDENT)), false)}</Text>
      ))}
      <Box flexGrow={1} />
      <ScreenFooter details={NO_DETAILS} item={resting} width={width} bar={layout.bar} hints={layout.hints} items={restoreHintItems(active, shape.hint)} notice={shape.notice} progress={progress} />
    </Box>
  );
}
