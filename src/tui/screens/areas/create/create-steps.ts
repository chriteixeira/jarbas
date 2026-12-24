import type { BackupSummary, CreateFailure, CreateResult } from "../../../../backup/create.js";
import { BACKUP_TEXTS, createText, longEnoughPassword } from "../../../../backup/texts.js";

/** Step 1: the path of the new backup file, prefilled with a name for today. */
export interface FileStep {
  kind: "file";
  value: string;
  notice?: string;
}

/** Step 2: the password. `typed` is the file as the user typed it (Escape gives it back), `file` the absolute path it names. */
export interface PasswordStep {
  kind: "password";
  typed: string;
  file: string;
  value: string;
  notice?: string;
}

/** Step 3: the password again. `password` is the first one. */
export interface AgainStep {
  kind: "again";
  typed: string;
  file: string;
  password: string;
  value: string;
}

/** Step 4: the question before the write. */
export interface ConfirmStep {
  kind: "confirm";
  typed: string;
  file: string;
  password: string;
}

/** The write runs, busy. The password went with it and is kept nowhere here. */
export interface WritingStep {
  kind: "writing";
  typed: string;
  file: string;
}

/** What the backup holds, a line per store. Escape leaves the page. */
export interface DoneStep {
  kind: "done";
  typed: string;
  file: string;
  summary: BackupSummary;
  top: number;
}

/** Nothing was written, and why. Escape goes back to the file. */
export interface FailedStep {
  kind: "failed";
  typed: string;
  file: string;
  failure: string;
}

export type CreateStep = FileStep | PasswordStep | AgainStep | ConfirmStep | WritingStep | DoneStep | FailedStep;

/** `YYYY-MM-DD` of `now` in `timeZone` (the system zone when absent). */
function isoDay(now: Date, timeZone: string | undefined): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The name the file step starts with: a file in the home folder named for the day. */
export const suggestedFile = (now: Date, timeZone?: string): string => `~/jarbas-backup-${isoDay(now, timeZone)}.jbk`;

export const firstStep = (now: Date, timeZone?: string): FileStep => ({ kind: "file", value: suggestedFile(now, timeZone) });

/** After the checks of the file (`checkBackup`): its refusal on the file step, or the password. */
export function afterCheck(from: FileStep, file: string, refused: CreateFailure | undefined): FileStep | PasswordStep {
  return refused === undefined ? { kind: "password", typed: from.value, file, value: "" } : { ...from, notice: createText(refused) };
}

/** Enter on the password: too short stays with the fixed text, else the password again. */
export function afterPassword(from: PasswordStep): PasswordStep | AgainStep {
  if (!longEnoughPassword(from.value)) return { ...from, notice: BACKUP_TEXTS.tooShort };
  return { kind: "again", typed: from.typed, file: from.file, password: from.value, value: "" };
}

/** Enter on the password again: a mismatch goes back to an empty first password with the fixed text, a match to the question. */
export function afterAgain(from: AgainStep): PasswordStep | ConfirmStep {
  if (from.value !== from.password) return { kind: "password", typed: from.typed, file: from.file, value: "", notice: BACKUP_TEXTS.mismatch };
  return { kind: "confirm", typed: from.typed, file: from.file, password: from.password };
}

/** What the write came to: the summary, or the fixed text of its failure (a stop included). */
export function afterCreate(from: WritingStep, result: CreateResult): DoneStep | FailedStep {
  return result.ok ? { ...from, kind: "done", summary: result.summary, top: 0 } : { ...from, kind: "failed", failure: createText(result.failure) };
}

/**
 * Escape: undefined from the file step and from a written backup (the page is left, back to Settings, which forgets the passwords); one step back from
 * the passwords (the second to an empty first, the first to the file as typed) and from the question (to an empty second password); the file as typed
 * after a failure.
 */
export function stepBack(step: CreateStep): CreateStep | undefined {
  switch (step.kind) {
    case "file": return undefined;
    case "password": return { kind: "file", value: step.typed };
    case "again": return { kind: "password", typed: step.typed, file: step.file, value: "" };
    case "confirm": return { kind: "again", typed: step.typed, file: step.file, password: step.password, value: "" };
    case "writing": return { kind: "file", value: step.typed };
    case "done": return undefined;
    case "failed": return { kind: "file", value: step.typed };
  }
}
