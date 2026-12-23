import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, press, settleLoop } from "../../../../../test/tui-fixtures.js";
import { APP, blank, drawList, drawRestore, openConfirm, openList, project, scanOf } from "../../../../../test/restore-fixtures.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

/** The status line's resting text over `TWO`: what can be restored, the other store with files, and the projects with no readable folder, cut at 80. */
const TWO_STATUS = " Only Claude Code can be restored now. Also backed up: Codex. 2 projects with n…";

describe("RestoreScreen, the list", () => {
  it("draws, at 80 by 24, one row per project with its checkbox, folder, sessions, and size, the missing folder marked, no button, and the notes on the status line", async () => {
    const view = await drawList();
    expect(view.lines()).toEqual([
      "╭─ Restore · b.jbk ─────────────────────────────────────────── 0 of 2 checked ─╮",
      "│ Check the projects to restore. A file already there is never replaced.       │",
      "│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │",
      "│   [ ] /old/place: 1 session, 2.5 MB, folder not found                        │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      ...blank(17),
      TWO_STATUS,
      " space check · e folder · f find folders · esc back · ↑↓ jk move",
    ]);
  });

  it("says on the status line what can be restored and which stores also have files, and nothing of the stores when every one with files can be", async () => {
    const view = drawRestore();
    const held = [{ label: "Codex", files: 3, bytes: 4000, skipped: 0 }, { label: "OpenCode", files: 1, bytes: 9, skipped: 0 }, { label: "Jarbas", files: 2, bytes: 99, skipped: 0 }];
    await openList(view, scanOf([APP], { notRestorable: held }));
    expect(view.lines().at(-2)).toBe(" Only Claude Code can be restored now. Also backed up: Codex, OpenCode, Jarbas.");
    expect(view.lines()[5]).toBe(""); // Nothing under the panel.
    cleanup();
    const none = drawRestore();
    await openList(none, scanOf([APP], { notRestorable: [{ label: "Codex", files: 0, bytes: 0, skipped: 0 }] }));
    expect(none.lines().at(-2)).toBe("");
    expect(none.frame()).not.toContain("Only Claude Code");
  });

  it("gives the status line to a notice until the next key, then the resting text comes back", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain(" 1 of 2 checked "); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    view.restores[0]?.answer({ ok: false, failure: { code: "duplicate" } });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.restore.duplicate}`); });
    view.settle();
    await press(view.stdin, "x");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(TWO_STATUS); });
  });

  it("says when the backup has no project to restore, with the count of the others on the status line, and then lists only Escape", async () => {
    const view = drawRestore();
    await openList(view, scanOf([], { noFolder: 1 }));
    // No frame without rows, as on every area page.
    expect(view.lines().slice(0, 4)).toEqual([" Restore", "", ` ${BACKUP_TEXTS.list.none}`, ""]);
    expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.status.noFolder(1)}`);
    expect(view.lines().at(-1)).toBe(" esc back");
    await press(view.stdin, " ", ENTER, "e", "j", "f");
    await settleLoop();
    expect(view.lines().at(-1)).toBe(" esc back");
    expect(view.frame()).not.toContain("[ Restore");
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

  it("checks and unchecks a project with Enter as Space does, and never starts a restore from a project row", async () => {
    const view = await drawList();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app: 2 sessions, 1.5 KB                                          │"); });
    view.settle();
    expect(view.frame()).not.toContain(RESTORE_TEXTS.confirm.question);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │"); });
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    expect(view.frame()).not.toContain(RESTORE_TEXTS.confirm.question);
  });
});

describe("RestoreScreen, the Restore button", () => {
  /** The line under the panel. */
  const under = (view: { lines: () => string[] }): string | undefined => view.lines()[5];

  it("is not drawn while nothing is checked, and Down stops on the last project", async () => {
    const view = await drawList();
    expect(view.frame()).not.toContain("[ Restore");
    await press(view.stdin, "j", "j", "j");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ \[ \] \/old\/place/); });
    await settleLoop();
    expect(view.lines()[3]).toMatch(/^│ ❯ /);
    expect(under(view)).toBe("");
  });

  it("is drawn under the panel once a project is checked, with how many it restores, singular for one, lined up with the rows", async () => {
    const view = await drawList();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(under(view)).toBe("    [ Restore 1 project ]"); });
    expect(view.lines()[4]).toMatch(/^╰─+╯$/);
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    await press(view.stdin, BACKSPACE.repeat(10), "/work/new", ENTER);
    await vi.waitFor(() => { expect(under(view)).toBe("    [ Restore 2 projects ]"); });
  });

  it("takes the focus with Down and j from the last project, gives it back with Up and k, and has its own hints", async () => {
    const view = await drawList();
    await press(view.stdin, " ", "j", "j");
    await vi.waitFor(() => { expect(under(view)).toBe("  ❯ [ Restore 1 project ]"); });
    expect(view.lines()[3]).toMatch(/^│ {3}\[ \] \/old\/place/);
    expect(view.lines().at(-1)).toBe(" enter restore · esc back · ↑↓ jk move");
    await press(view.stdin, "j", "j"); // It is the last line: the focus stays.
    await settleLoop();
    expect(under(view)).toBe("  ❯ [ Restore 1 project ]");
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ \[ \] \/old\/place/); });
    expect(under(view)).toBe("    [ Restore 1 project ]");
    expect(view.lines().at(-1)).toBe(" space check · e folder · f find folders · esc back · ↑↓ jk move");
    await press(view.stdin, "\u001B[B");
    await vi.waitFor(() => { expect(under(view)).toBe("  ❯ [ Restore 1 project ]"); });
    await press(view.stdin, "\u001B[A");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ \[ \] \/old\/place/); });
  });

  it("asks on Enter and on Space, and does nothing on `e`", async () => {
    const view = await drawList();
    await press(view.stdin, " ", "j", "j", "e");
    await settleLoop();
    expect(view.frame()).not.toContain(RESTORE_TEXTS.intoFolder);
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.confirm.question); });
    expect(view.restore).not.toHaveBeenCalled();
    view.settle();
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(under(view)).toBe("  ❯ [ Restore 1 project ]"); });
    view.settle();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.confirm.heading(1)); });
  });

  it("goes with the last check, and the focus is back on the last project", async () => {
    const view = await drawList();
    await press(view.stdin, " ", "j");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ /); });
    await press(view.stdin, "k", " ");
    await vi.waitFor(() => { expect(view.lines()[2]).toMatch(/^│ ❯ \[ \]/); });
    expect(view.frame()).not.toContain("[ Restore");
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(view.lines()[3]).toMatch(/^│ ❯ /); });
  });

  it("keeps the last project in view on a windowed list while it has the focus", async () => {
    const many = scanOf(Array.from({ length: 12 }, (_, index) => project(`/work/p${String(index).padStart(2, "0")}`)));
    const view = drawRestore({ height: 10, existing: many.projects.map((item) => item.folder) });
    await openList(view, many);
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.frame()).toContain("[ Restore 1 project ]"); });
    const rows = (): string[] => view.lines().filter((line) => line.includes("/work/p"));
    expect(rows()).toHaveLength(4); // The button takes a line under the panel.
    for (let step = 0; step < 12; step += 1) await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.frame()).toContain("❯ [ Restore 1 project ]"); });
    expect(rows().at(-1)).toContain("/work/p11");
    expect(rows().some((line) => line.startsWith("│ ❯"))).toBe(false);
  });
});
