import { describe, expect, it } from "vitest";
import { cellWidth } from "../../../../text.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { project, restored, scanOf, summaryOf } from "../../../../../test/restore-fixtures.js";
import {
  afterRestore, afterScanFailure, asked, backupFile, checkedCount, onButton, openField, projectsStep, rowText, selectionsOf, stepBack, targetFolder, toggled, withTarget,
} from "./restore-steps.js";
import type { PasswordStep, ProjectsStep } from "./restore-steps.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

const PLACES = { cwd: "/work", home: "/home/me" };
const PASSWORD_STEP: PasswordStep = { kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "typed-password" };
const APP = project("/work/app");
const GONE = project("/old/place", { sessions: 1 });

function list(missing: boolean[] = [false, true]): ProjectsStep {
  return projectsStep(PASSWORD_STEP, scanOf([APP, GONE]), missing);
}

describe("backupFile", () => {
  it.each([
    ["an absolute path", "/data/b.jbk", "/data/b.jbk"],
    ["a relative path, from the folder Jarbas runs in", "backups/b.jbk", "/work/backups/b.jbk"],
    ["a path from home", "~/b.jbk", "/home/me/b.jbk"],
    ["home itself", "~", "/home/me"],
    ["a path with spaces around it (a paste)", "  /data/b.jbk  ", "/data/b.jbk"],
    ["a path with dots in it, made plain", "/data/x/../b.jbk", "/data/b.jbk"],
    ["nothing", "", undefined],
    ["only spaces", "   ", undefined],
  ])("reads %s", (_name, typed, file) => {
    expect(backupFile(typed, PLACES)).toBe(file);
  });
});

describe("targetFolder", () => {
  it.each([
    ["an absolute folder, its trailing slash dropped", "/work/new/", "/work/new"],
    ["a folder from home", "~/new", "/home/me/new"],
    ["a relative folder, refused", "new", undefined],
    ["a `~user` folder, refused", "~other/new", undefined],
    ["nothing", "", undefined],
  ])("reads %s", (_name, typed, folder) => {
    expect(targetFolder(typed, PLACES.home)).toBe(folder);
  });
});

describe("afterScanFailure", () => {
  it("asks for the password again, empty, after a wrong password and after a stop", () => {
    expect(afterScanFailure(PASSWORD_STEP, { code: "read-failed", read: { code: "wrong-password" } })).toEqual({ ...PASSWORD_STEP, value: "", notice: BACKUP_TEXTS.read["wrong-password"] });
    expect(afterScanFailure(PASSWORD_STEP, { code: "interrupted" })).toEqual({ ...PASSWORD_STEP, value: "", notice: BACKUP_TEXTS.scanStopped });
  });

  it("goes back to the file, as typed, for every failure about the file, with its fixed text and only the error code", () => {
    expect(afterScanFailure(PASSWORD_STEP, { code: "read-failed", read: { code: "unreadable", errno: "ENOENT" } })).toEqual({ kind: "file", value: "b.jbk", notice: "Could not read the backup file (ENOENT)." });
    for (const code of ["not-backup", "unknown-format", "damaged", "truncated", "unsafe-path", "checksum", "invalid"] as const) {
      expect(afterScanFailure(PASSWORD_STEP, { code: "read-failed", read: { code } }), code).toEqual({ kind: "file", value: "b.jbk", notice: BACKUP_TEXTS.read[code] });
    }
  });
});

describe("afterRestore", () => {
  const summary = summaryOf([restored(APP)]);

  it("shows the result of a restore that ended, and of one that stopped with the text of the stop", () => {
    expect(afterRestore(list(), { ok: true, summary })).toEqual({ kind: "result", back: list(), summary, top: 0 });
    expect(afterRestore(list(), { ok: false, failure: { code: "write-failed", errno: "ENOSPC" }, summary })).toEqual({
      kind: "result", back: list(), summary, top: 0, failure: "Could not write a restored file (ENOSPC). The files restored before were kept.",
    });
    expect(afterRestore(list(), { ok: false, failure: { code: "read-failed", read: { code: "truncated" } }, summary })).toMatchObject({ failure: BACKUP_TEXTS.read.truncated });
  });

  it("goes back to the list with the text of a refusal, which wrote nothing", () => {
    expect(afterRestore(list(), { ok: false, failure: { code: "duplicate" } })).toEqual({ ...list(), notice: BACKUP_TEXTS.restore.duplicate });
  });
});

describe("stepBack", () => {
  it("goes from the file to Home, and from each other step one step back, dropping the password and the scan", () => {
    expect(stepBack({ kind: "file", value: "x" })).toBeUndefined();
    expect(stepBack(PASSWORD_STEP)).toEqual({ kind: "file", value: "b.jbk" });
    expect(stepBack(list())).toEqual({ kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "" });
    expect(stepBack({ kind: "result", back: { ...list(), notice: "old" }, summary: summaryOf([]), top: 0 })).toEqual(list());
  });
});

describe("the list", () => {
  it("starts with nothing checked, the first row selected, and keeps the scan object itself", () => {
    const scan = scanOf([APP, GONE]);
    const step = projectsStep(PASSWORD_STEP, scan, [false, true]);
    expect(step.scan).toBe(scan);
    expect(step.picks).toEqual([{ checked: false }, { checked: false }]);
    expect(step.password).toBe("typed-password");
    expect(checkedCount(step)).toBe(0);
  });

  it("checks and unchecks a row whose folder is here", () => {
    const checked = toggled(list());
    expect(checked.picks[0]).toEqual({ checked: true });
    expect(toggled(checked).picks[0]).toEqual({ checked: false });
  });

  it("opens the field for a row whose folder is not here and has no other folder, holding its folder, and checks it only once a folder is accepted", () => {
    const opened = toggled({ ...list(), selected: 1 });
    expect(opened.picks[1]).toEqual({ checked: false });
    expect(opened.field).toEqual({ index: 1, value: "/old/place", check: true });
    const accepted = withTarget(opened, opened.field ?? { index: 1, value: "", check: true }, "/work/new");
    expect(accepted.picks[1]).toEqual({ checked: true, target: "/work/new" });
    expect(accepted.field).toBeUndefined();
    expect(toggled({ ...accepted, selected: 1 }).picks[1]).toEqual({ checked: false, target: "/work/new" });
  });

  it("checks a row whose folder is not here once it has another folder, without the field", () => {
    const step = { ...list(), selected: 1, picks: [{ checked: false }, { checked: false, target: "/work/new" }] };
    expect(toggled(step).picks[1]).toEqual({ checked: true, target: "/work/new" });
    expect(toggled(step).field).toBeUndefined();
  });

  it("opens the field with `e` for any row, with its other folder when it has one, and leaves the check as it is", () => {
    expect(openField(list(), false).field).toEqual({ index: 0, value: "/work/app", check: false });
    const step = { ...list(), picks: [{ checked: true, target: "/work/elsewhere" }, { checked: false }] };
    const opened = openField(step, false);
    expect(opened.field?.value).toBe("/work/elsewhere");
    expect(withTarget(opened, { index: 0, value: "", check: false }, "/work/app").picks[0]).toEqual({ checked: true, target: undefined });
  });

  it("asks the restore for each checked project by store and name, into its own folder or the other one", () => {
    const step = { ...list(), picks: [{ checked: true }, { checked: true, target: "/work/new" }] };
    expect(selectionsOf(step)).toEqual([{ source: "claude-code", key: "-work-app", target: "/work/app" }, { source: "claude-code", key: "-old-place", target: "/work/new" }]);
    expect(selectionsOf({ ...step, picks: [{ checked: false }, { checked: true }] })).toEqual([{ source: "claude-code", key: "-old-place", target: "/old/place" }]);
  });
});

describe("the Restore row", () => {
  it("is the selection one past the last project, and asks to confirm only with something checked", () => {
    expect(onButton(list())).toBe(false);
    expect(onButton({ ...list(), selected: 1 })).toBe(false);
    expect(onButton({ ...list(), selected: 2 })).toBe(true);
    expect(asked(list())).toEqual({ ...list(), notice: RESTORE_TEXTS.noneChecked });
    const checked = { ...list(), picks: [{ checked: true }, { checked: false }] };
    expect(asked({ ...checked, notice: "old" })).toEqual({ ...checked, confirming: true, notice: undefined });
  });
});

describe("rowText", () => {
  it("says the folder, its sessions and size, and that a missing folder is not here until it has another folder", () => {
    expect(rowText(APP, { checked: false }, false, 70)).toEqual({ main: "/work/app: 2 sessions, 1.5 KB", note: "" });
    expect(rowText(GONE, { checked: false }, true, 70)).toEqual({ main: "/old/place: 1 session, 1.5 KB, ", note: RESTORE_TEXTS.folderNotFound });
    expect(rowText(GONE, { checked: true, target: "/work/new" }, true, 70)).toEqual({ main: "/old/place as /work/new: 1 session, 1.5 KB", note: "" });
  });

  it("cuts the folder from its start when the row is too narrow, so the counts and the note stay, and never draws a control character", () => {
    const long = project(`/very/long/${"x".repeat(60)}/end\u001B[31m`);
    const text = rowText(long, { checked: false }, true, 60);
    expect(cellWidth(text.main + text.note)).toBe(60);
    expect(text.main).toMatch(/^….*end�\[31m: 2 sessions, 1\.5 KB, $/);
    expect(text.note).toBe(RESTORE_TEXTS.folderNotFound);
  });
});
