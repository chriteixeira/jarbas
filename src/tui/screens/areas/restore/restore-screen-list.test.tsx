import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press, settleLoop, spinning } from "../../../../../test/tui-fixtures.js";
import { APP, GONE, SECRET, TWO, blank, drawList, drawRestore, openConfirm, openList, project, restored, scanOf, secretShown, summaryOf } from "../../../../../test/restore-fixtures.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { BUSY_TEXTS } from "../../../lib/status-texts.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

describe("RestoreScreen, the list", () => {
  it("draws, at 80 by 24, one row per project with its checkbox, folder, sessions, and size, the missing folder marked, then the notes as `backup list` says them", async () => {
    const view = await drawList();
    expect(view.lines()).toEqual([
      "╭─ Restore · b.jbk ─────────────────────────────────────────── 0 of 2 checked ─╮",
      "│ Check the projects to restore. A file already there is never replaced.       │",
      "│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │",
      "│   [ ] /old/place: 1 session, 2.5 MB, folder not found                        │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " 2 projects with no readable folder, cannot be restored.",
      " Codex: 3 files, 4.0 KB, cannot be restored yet",
      ...blank(16),
      " space check · e folder · enter restore · esc back · ↑↓ jk move",
    ]);
  });

  it("says when the backup has no project to restore, and then lists only Escape", async () => {
    const view = drawRestore();
    await openList(view, scanOf([], { noFolder: 1 }));
    // No frame without rows, as on every area page.
    expect(view.lines().slice(0, 4)).toEqual([" Restore", "", ` ${BACKUP_TEXTS.list.none}`, ` ${BACKUP_TEXTS.list.noFolder(1)}`]);
    expect(view.lines().at(-1)).toBe(" esc back");
    await press(view.stdin, " ", ENTER, "e");
    await settleLoop();
    expect(view.lines().at(-1)).toBe(" esc back");
  });

  it("checks and unchecks with Space, counts the checked in the border, and moves with j, k, and the arrows", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app: 2 sessions, 1.5 KB                                          │"); });
    expect(view.lines()[0]).toContain(" 1 of 2 checked ");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ \[ \] \/old\/place/); });
    await press(view.stdin, "k", " ");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │"); });
    expect(view.lines()[0]).toContain(" 0 of 2 checked ");
  });

  it("scrolls the rows in a window that follows the selection when they do not fit the height", async () => {
    const many = scanOf(Array.from({ length: 12 }, (_, index) => project(`/work/p${String(index).padStart(2, "0")}`)));
    const view = drawRestore({ height: 10, existing: many.projects.map((item) => item.folder) });
    await openList(view, many);
    const rows = (): string[] => view.lines().filter((line) => line.includes("/work/p"));
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toContain("/work/p00");
    for (let step = 0; step < 7; step += 1) await press(view.stdin, "j");
    await vi.waitFor(() => { expect(rows().find((line) => line.startsWith("│ ❯"))).toContain("/work/p07"); });
    expect(rows().at(-1)).toContain("/work/p07");
    expect(rows()[0]).toContain("/work/p03");
  });

  it("refuses Enter with nothing checked, with one fixed text", async () => {
    const view = await drawList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${RESTORE_TEXTS.noneChecked}`); });
    expect(view.frame()).not.toContain(RESTORE_TEXTS.confirm.question);
  });
});

describe("RestoreScreen, the restore", () => {
  it("asks first, saying how many projects and that no file is replaced; No and Escape go back to the list as it was", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 1 of 2 checked "); });
    await openConfirm(view);
    expect(view.lines().slice(0, 12)).toEqual([
      " Restore",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  Restore 1 project?                                                  │",
      " │                                                                      │",
      " │  Jarbas writes their session files into the session folders of       │",
      " │  Claude Code. A file that is already there is never replaced.        │",
      " │                                                                      │",
      " │  Restore now?                                                        │",
      " │                                                                      │",
      " │   ❯ Yes      No                                                      │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
    ]);
    expect(view.lines().at(-1)).toBe(" ←→ choose · enter confirm · esc back");
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app: 2 sessions, 1.5 KB                                          │"); });
    view.settle();
    await openConfirm(view);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    expect(view.restore).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("restores on Yes, busy with the spinner and only Escape, with the scan object as the scan returned it, the password, and the checked projects", async () => {
    const view = await drawList();
    await press(view.stdin, " ", "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.askTarget); });
    await press(view.stdin, BACKSPACE.repeat(10), "/work/new", ENTER);
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 2 of 2 checked "); });
    await openConfirm(view);
    // A double Enter: the second one must not start a second restore.
    await press(view.stdin, ENTER, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toMatch(spinning(BUSY_TEXTS.restoring)); });
    expect(view.lines().at(-1)).toBe(" esc cancel");
    const request = view.restores[0]?.request;
    expect(request?.scan).toBe(TWO); // The object the scan answered with, not a copy.
    expect(request?.file).toBe("/work/b.jbk");
    expect(request?.password).toBe(SECRET);
    expect(request?.selections).toEqual([{ source: "claude-code", key: "-work-app", target: "/work/app" }, { source: "claude-code", key: "-old-place", target: "/work/new" }]);
    await settleLoop();
    expect(view.restore).toHaveBeenCalledOnce();
    expect(secretShown(view)).toBe(false);
  });

  it("shows per project what came back, the total, why files were skipped, and how to see them in Sessions; Escape goes back to the list", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 1 of 2 checked "); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    view.restores[0]?.answer({ ok: true, summary: summaryOf([restored(APP, { existing: 2, skipped: 1 }), restored(GONE, { target: "/work/new" })]) });
    await vi.waitFor(() => {
      expect(view.lines()).toEqual([
        "╭─ Restore · b.jbk ────────────────────────────────────────────────────────────╮",
        "│ What each project got back:                                                  │",
        "│ /work/app: 3 files restored, 1.2 KB, 2 already there, 1 skipped              │",
        "│ /old/place as /work/new: 3 files restored, 1.2 KB, 0 already there           │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
        " Total: 6 files restored, 2.4 KB, 2 already there, 1 skipped",
        ` ${BACKUP_TEXTS.restore.skippedWhy}`,
        ` ${RESTORE_TEXTS.sync}`,
        ...blank(15),
        " esc back",
      ]);
    });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app: 2 sessions, 1.5 KB                                          │"); });
  });

  it("cancels the restore on Escape and shows what was placed before the stop, with the fixed text of the stop", async () => {
    const view = await drawList({ stopped: summaryOf([restored(APP, { files: 1, bytes: 300 })]) });
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 1 of 2 checked "); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.restore.interrupted}`); });
    expect(view.restores[0]?.signal.aborted).toBe(true);
    expect(view.lines()[2]).toBe("│ /work/app: 1 file restored, 300 B, 0 already there                           │");
    expect(view.lines()[4]).toBe(" Total: 1 file restored, 300 B, 0 already there");
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("shows a write failure with its error code only, and a refusal (nothing written) back on the list", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 1 of 2 checked "); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    view.restores[0]?.answer({ ok: false, failure: { code: "write-failed", errno: "ENOSPC" }, summary: summaryOf([restored(APP, { files: 0, bytes: 0 })]) });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(" Could not write a restored file (ENOSPC). The files restored before were kept."); });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    view.settle();
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(2); });
    view.restores[1]?.answer({ ok: false, failure: { code: "unsafe-store" } });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.restore["unsafe-store"]}`); });
    expect(view.frame()).toContain(RESTORE_TEXTS.pick);
  });

  it("scrolls a result taller than its window with j and k, and lists scroll only then", async () => {
    const many = scanOf(Array.from({ length: 9 }, (_, index) => project(`/work/p${index}`)));
    const view = drawRestore({ height: 12, existing: many.projects.map((item) => item.folder) });
    await openList(view, many);
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(" 1 of 9 checked "); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    view.restores[0]?.answer({ ok: true, summary: summaryOf(many.projects.map((item) => restored(item))) });
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" esc back · ↑↓ jk scroll"); });
    const rows = (): string[] => view.lines().filter((line) => line.includes("/work/p"));
    expect(rows()[0]).toContain("/work/p0:");
    view.settle();
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(rows()[0]).toContain("/work/p2:"); });
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(rows()[0]).toContain("/work/p1:"); });
  });
});
