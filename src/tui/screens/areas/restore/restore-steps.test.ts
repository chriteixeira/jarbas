import { describe, expect, it } from "vitest";
import { cellWidth } from "../../../../text.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { project, restored, scanOf, summaryOf } from "../../../../../test/restore-fixtures.js";
import {
  afterRestore, afterScanFailure, asked, backupFile, canSearch, checkedCount, chosen, folderBack, folderChoices, onButton, openFolder, projectsStep, rowText,
  selectableCount, selectionsOf, stepBack, targetFolder, toggled, withTarget,
} from "./restore-steps.js";
import type { FolderDialog, PasswordStep, ProjectsStep } from "./restore-steps.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

const PLACES = { cwd: "/work", home: "/home/me" };
const PASSWORD_STEP: PasswordStep = { kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "typed-password" };
const APP = project("/work/app");
const GONE = project("/old/place", { sessions: 1 });

/** The list over APP and GONE, with the question closed (as after No). */
function list(missing: boolean[] = [false, true]): ProjectsStep {
  return { ...projectsStep(PASSWORD_STEP, scanOf([APP, GONE]), missing), dialog: undefined };
}

/** The folder dialog the step has open. */
function folderDialog(step: ProjectsStep): FolderDialog {
  if (step.dialog?.kind !== "folder") throw new Error("no folder dialog");
  return step.dialog;
}

describe("backupFile", () => {
  it.each([
    ["an absolute path", "/data/b.jbk", "/data/b.jbk"],
    ["a relative path, from the folder Jarbas runs in", "backups/b.jbk", "/work/backups/b.jbk"],
    ["a path from home", "~/b.jbk", "/home/me/b.jbk"],
    ["home itself", "~", "/home/me"],
    ["a path from home with a second slash, still under home", "~//b.jbk", "/home/me/b.jbk"],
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
    ["a folder from home, its trailing slash dropped (Tab leaves one)", "~/new/", "/home/me/new"],
    ["a folder from home with a second slash, still under home", "~//etc", "/home/me/etc"],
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
  it("starts with nothing checked or found, the first row selected, keeps the scan object itself, and asks first when a folder is not here", () => {
    const scan = scanOf([APP, GONE]);
    const step = projectsStep(PASSWORD_STEP, scan, [false, true]);
    expect(step.scan).toBe(scan);
    expect(step.picks).toEqual([{ checked: false }, { checked: false }]);
    expect(step.found).toEqual([[], []]);
    expect(step.searched).toBe(false);
    expect(step.password).toBe("typed-password");
    expect(checkedCount(step)).toBe(0);
    expect(step.dialog).toEqual({ kind: "ask" });
    expect(projectsStep(PASSWORD_STEP, scan, [false, false]).dialog).toBeUndefined();
  });

  it("offers to look for the folders while a row needs one and no search has ended", () => {
    expect(canSearch(list())).toBe(true);
    expect(canSearch({ ...list(), searched: true })).toBe(false);
    expect(canSearch(list([false, false]))).toBe(false);
    expect(canSearch({ ...list(), picks: [{ checked: false }, { checked: false, target: "/work/new" }] })).toBe(false);
  });

  it("checks and unchecks a row whose folder is here", () => {
    const checked = toggled(list());
    expect(checked.picks[0]).toEqual({ checked: true });
    expect(toggled(checked).picks[0]).toEqual({ checked: false });
  });

  it("opens the folder dialog, on its typed line, for a row whose folder is not here with nothing found, and checks it only once a folder is accepted", () => {
    const opened = toggled({ ...list(), selected: 1 });
    expect(opened.picks[1]).toEqual({ checked: false });
    expect(opened.dialog).toEqual({ kind: "folder", index: 1, check: true, choice: 0, top: 0, field: { value: "/old/place" } });
    const accepted = withTarget(opened, folderDialog(opened), "/work/new");
    expect(accepted.picks[1]).toEqual({ checked: true, target: "/work/new" });
    expect(accepted.dialog).toBeUndefined();
    expect(toggled({ ...accepted, selected: 1 }).picks[1]).toEqual({ checked: false, target: "/work/new" });
  });

  it("checks a row whose folder is not here once it has another folder, without the dialog", () => {
    const step = { ...list(), selected: 1, picks: [{ checked: false }, { checked: false, target: "/work/new" }] };
    expect(toggled(step).picks[1]).toEqual({ checked: true, target: "/work/new" });
    expect(toggled(step).dialog).toBeUndefined();
  });

  it("lists in the folder dialog the folders found, keeping the original folder when it is here, and the typed line last", () => {
    const step = { ...list(), found: [[], ["/home/me/a/place", "/home/me/b/place"]] };
    expect(folderChoices(step, 0)).toEqual([{ kind: "keep" }, { kind: "type" }]);
    expect(folderChoices(step, 1)).toEqual([{ kind: "found", folder: "/home/me/a/place" }, { kind: "found", folder: "/home/me/b/place" }, { kind: "type" }]);
  });

  it("opens the folder dialog with `e` for any row, on the line of its folder as it is now, and leaves the check as it is", () => {
    expect(openFolder(list(), false).dialog).toEqual({ kind: "folder", index: 0, check: false, choice: 0, top: 0 });
    const found = { ...list(), selected: 1, found: [[], ["/home/me/a/place", "/home/me/b/place"]], picks: [{ checked: false }, { checked: true, target: "/home/me/b/place" }] };
    expect(folderDialog(openFolder(found, false)).choice).toBe(1);
    const step = { ...list(), picks: [{ checked: true, target: "/work/elsewhere" }, { checked: false }] };
    const opened = openFolder(step, false);
    expect(folderDialog(opened).choice).toBe(1);
    expect(withTarget(opened, folderDialog(opened), "/work/app").picks[0]).toEqual({ checked: true, target: undefined });
  });

  it("takes a found folder or the original one at once on Enter, given by the user, and opens the typed line, holding the folder as it is now, on the last", () => {
    const step = { ...list(), selected: 1, found: [[], ["/home/me/a/place"]], picks: [{ checked: false }, { checked: false, target: "/home/me/a/place", found: true }] };
    const opened = openFolder(step, true);
    expect(chosen(opened, folderDialog(opened)).picks[1]).toEqual({ checked: true, target: "/home/me/a/place" });
    const keep = openFolder(list(), false);
    expect(chosen({ ...keep, picks: [{ checked: false, target: "/x" }, { checked: false }] }, folderDialog(keep)).picks[0]).toEqual({ checked: false, target: undefined });
    const typed = chosen(opened, { ...folderDialog(opened), choice: 1 });
    expect(typed.dialog).toEqual({ ...folderDialog(opened), choice: 1, field: { value: "/home/me/a/place" } });
  });

  it("goes back on Escape from the typed line to the lines, and from the lines (or a typed line that is the only line) out with nothing changed", () => {
    const step = { ...list(), found: [[], ["/home/me/a/place"]] };
    const opened = folderDialog(openFolder({ ...step, selected: 1 }, false));
    expect(folderBack(step, { ...opened, field: { value: "x" } }).dialog).toEqual(opened);
    expect(folderBack(step, opened).dialog).toBeUndefined();
    const only = folderDialog(openFolder({ ...list(), selected: 1 }, true));
    expect(folderBack(list(), only).dialog).toBeUndefined();
  });

  it("asks the restore for each checked project by store and name, into its own folder or the other one", () => {
    const step = { ...list(), picks: [{ checked: true }, { checked: true, target: "/work/new" }] };
    expect(selectionsOf(step)).toEqual([{ source: "claude-code", key: "-work-app", target: "/work/app" }, { source: "claude-code", key: "-old-place", target: "/work/new" }]);
    expect(selectionsOf({ ...step, picks: [{ checked: false }, { checked: true }] })).toEqual([{ source: "claude-code", key: "-old-place", target: "/old/place" }]);
  });
});

describe("the Restore button", () => {
  it("is there only while a project is checked, as the selection one past the last project, and asks to confirm only with something checked", () => {
    const checked = { ...list(), picks: [{ checked: true }, { checked: false }] };
    expect(selectableCount(list())).toBe(2);
    expect(selectableCount(checked)).toBe(3);
    expect(onButton({ ...list(), selected: 2 })).toBe(false);
    expect(onButton({ ...checked, selected: 1 })).toBe(false);
    expect(onButton({ ...checked, selected: 2 })).toBe(true);
    expect(asked(list())).toEqual({ ...list(), notice: RESTORE_TEXTS.noneChecked });
    expect(asked({ ...checked, notice: "old" })).toEqual({ ...checked, dialog: { kind: "confirm" }, notice: undefined });
  });

  it("gives the focus back to the last project when the last check goes by any path", () => {
    const checked = { ...list(), picks: [{ checked: true }, { checked: false }], selected: 2 };
    const unchecked = toggled({ ...checked, selected: 0 });
    expect(unchecked.selected).toBe(0);
    // A selection left on the button while the check goes (no key does this today; the state stays valid).
    const left = withTarget({ ...checked, picks: [{ checked: false }, { checked: false }] }, { kind: "folder", index: 1, check: false, choice: 0, top: 0 }, "/work/new");
    expect(left.selected).toBe(1);
  });
});

describe("rowText", () => {
  it("says the folder, its sessions and size, and that a missing folder is not here until it has another folder", () => {
    expect(rowText(APP, { checked: false }, false, 0, 70)).toEqual({ main: "/work/app: 2 sessions, 1.5 KB", note: "", quiet: false });
    expect(rowText(GONE, { checked: false }, true, 0, 70)).toEqual({ main: "/old/place: 1 session, 1.5 KB, ", note: RESTORE_TEXTS.folderNotFound, quiet: false });
    expect(rowText(GONE, { checked: true, target: "/work/new" }, true, 0, 70)).toEqual({ main: "/old/place as /work/new: 1 session, 1.5 KB", note: "", quiet: false });
  });

  it("says how many folders were found while none is the row's folder, and marks, quietly, a folder Jarbas found", () => {
    expect(rowText(GONE, { checked: false }, true, 3, 70)).toEqual({ main: "/old/place: 1 session, 1.5 KB, ", note: "3 folders found", quiet: false });
    expect(rowText(GONE, { checked: false }, true, 1, 70).note).toBe("1 folder found");
    expect(rowText(GONE, { checked: false, target: "/n/place", found: true }, true, 1, 70)).toEqual({ main: "/old/place as /n/place: 1 session, 1.5 KB ", note: "(found)", quiet: true });
  });

  it("cuts the folder from its start when the row is too narrow, so the counts and the note stay, and never draws a control character", () => {
    const long = project(`/very/long/${"x".repeat(60)}/end\u001B[31m`);
    const text = rowText(long, { checked: false }, true, 0, 60);
    expect(cellWidth(text.main + text.note)).toBe(60);
    expect(text.main).toMatch(/^….*end�\[31m: 2 sessions, 1\.5 KB, $/);
    expect(text.note).toBe(RESTORE_TEXTS.folderNotFound);
  });

  describe("a row with another folder (`old as new`) that does not fit", () => {
    const OLD = project("/Users/me/project/owner/bga");
    const FOUND = { checked: false, target: "/home/me/Projects/personal/bga", found: true };
    const row = (width: number, pick: typeof FOUND | { checked: boolean; target: string } = FOUND): string => {
      const text = rowText(OLD, pick, true, 1, width);
      expect(cellWidth(text.main + text.note), String(width)).toBeLessThanOrEqual(width);
      return text.main + text.note;
    };

    it("cuts the old folder from its start first, so `as` and the whole new folder stay", () => {
      expect(row(89)).toBe("/Users/me/project/owner/bga as /home/me/Projects/personal/bga: 2 sessions, 1.5 KB (found)"); // It fits whole.
      expect(row(80)).toBe("…project/owner/bga as /home/me/Projects/personal/bga: 2 sessions, 1.5 KB (found)");
      expect(row(70)).toBe("…ner/bga as /home/me/Projects/personal/bga: 2 sessions, 1.5 KB (found)");
    });

    it("keeps at least the old folder's last segment after an ellipsis, and then cuts the new folder from its start", () => {
      expect(row(67)).toBe("…/bga as /home/me/Projects/personal/bga: 2 sessions, 1.5 KB (found)"); // The old folder is down to its last segment.
      expect(row(60)).toBe("…/bga as …/Projects/personal/bga: 2 sessions, 1.5 KB (found)");
      expect(row(40)).toBe("…/bga as …ga: 2 sessions, 1.5 KB (found)");
    });

    it("cuts a folder the user chose the same way, with no note", () => {
      expect(row(52, { checked: true, target: "/home/me/Projects/personal/bga" })).toBe("…/bga as …/Projects/personal/bga: 2 sessions, 1.5 KB");
    });

    it("falls back to the cut of any row when the new folder would keep less than an ellipsis and one character", () => {
      expect(row(39)).toBe("…/bga as …a: 2 sessions, 1.5 KB (found)");
      expect(row(38)).toBe("…sonal/bga: 2 sessions, 1.5 KB (found)");
      expect(row(20)).toBe(rowText(OLD, { checked: false }, false, 0, 20 - " (found)".length).main + " (found)");
    });

    it("never draws a control character of either folder", () => {
      const text = rowText(project(`/old/${"x".repeat(40)}/a\u001B[31m`), { checked: false, target: `/new/${"y".repeat(40)}/b\u0007`, found: true }, true, 1, 60);
      expect(text.main).not.toMatch(/[\u0000-\u001F\u007F]/);
      expect(text.main).toMatch(/^…\/a�\[31m as …y*\/b�: /);
    });
  });
});
