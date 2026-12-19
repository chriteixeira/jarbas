import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press, settleLoop, spinning } from "../../../../../test/tui-fixtures.js";
import { CWD, HOME, SECRET, drawRestore, openList, project, scanOf, scanWith, secretShown, typeFile } from "../../../../../test/restore-fixtures.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { BUSY_TEXTS } from "../../../lib/status-texts.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

const blank = (count: number): string[] => Array.from({ length: count }, () => "");

describe("RestoreScreen, the file and the password", () => {
  it("draws, at 80 by 24, the panel with the title, what to type, and the field with its cursor, then the hints", async () => {
    const view = drawRestore();
    await press(view.stdin, "~/backups/b.jbk");
    await vi.waitFor(() => {
      expect(view.lines()).toEqual([
        "╭─ Restore ────────────────────────────────────────────────────────────────────╮",
        "│ Path of the backup file (from this folder, or ~/ for your home):             │",
        "│ ~/backups/b.jbk_                                                             │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
        ...blank(18),
        "",
        " enter next · esc back",
      ]);
    });
  });

  it("takes Backspace, a paste, and `q` and digits as letters", async () => {
    const view = drawRestore();
    await press(view.stdin, "/data/q1", BACKSPACE, "/b .jbk");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ /data/q/b .jbk_                                                              │"); });
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("refuses Enter with nothing typed, with one fixed text, and the text goes with the next key", async () => {
    const view = drawRestore();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${RESTORE_TEXTS.noFile}`); });
    await press(view.stdin, "x");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(""); });
  });

  it("goes Home on Escape from the first step", async () => {
    const view = drawRestore();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
  });

  it("asks for the password with the file's name in the border, draws one mark per character and never the password, and goes back to the file as typed", async () => {
    const view = drawRestore();
    await typeFile(view, "~/backups/b.jbk");
    for (const key of "hunter2") view.stdin.write(key);
    await vi.waitFor(() => {
      expect(view.lines().slice(0, 4)).toEqual([
        "╭─ Restore · b.jbk ────────────────────────────────────────────────────────────╮",
        "│ Password of the backup:                                                      │",
        "│ *******_                                                                     │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
      ]);
    });
    expect(view.lines().at(-1)).toBe(" enter read · esc back");
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ~/backups/b.jbk_                                                             │"); });
    expect(view.frames.some((frame) => frame.includes("hunter2"))).toBe(false);
  });

  it("refuses a password shorter than any backup has before it reads anything, with the fixed text", async () => {
    const view = drawRestore();
    await typeFile(view);
    await press(view.stdin, "short", ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.tooShort}`); });
    expect(view.scan).not.toHaveBeenCalled();
  });

  it("reads the backup busy, with the spinner and only Escape listed, and passes the file from the folder Jarbas runs in and from home", async () => {
    const view = drawRestore();
    await typeFile(view, "b.jbk");
    await press(view.stdin, SECRET, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toMatch(spinning(BUSY_TEXTS.scanning)); });
    expect(view.lines().at(-1)).toBe(" esc cancel");
    expect(view.scan).toHaveBeenCalledWith(`${CWD}/b.jbk`, SECRET, expect.any(AbortSignal));
    await press(view.stdin, "x", BACKSPACE, ENTER); // Ignored while busy.
    expect(view.scan).toHaveBeenCalledOnce();
    cleanup();
    const other = drawRestore();
    await typeFile(other, "~/b.jbk");
    await press(other.stdin, SECRET, ENTER);
    await vi.waitFor(() => { expect(other.scan).toHaveBeenCalledWith(`${HOME}/b.jbk`, SECRET, expect.any(AbortSignal)); });
    expect(secretShown(view) || secretShown(other)).toBe(false);
  });

  it("cancels the read on Escape: back to an empty password with the fixed text, and the page takes keys again", async () => {
    const view = drawRestore();
    await typeFile(view);
    await press(view.stdin, SECRET, ENTER);
    await vi.waitFor(() => { expect(view.scans).toHaveLength(1); });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.scanStopped}`); });
    expect(view.scans[0]?.signal.aborted).toBe(true);
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    expect(view.lines().at(-1)).toBe(" enter read · esc back");
    expect(view.onClose).not.toHaveBeenCalled();
    view.settle();
    await press(view.stdin, "a");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ *_                                                                           │"); });
  });

  it("asks for the password again after a wrong one, and goes back to the file for a file that cannot be read or is not a backup", async () => {
    const view = drawRestore();
    await typeFile(view, "b.jbk");
    await scanWith(view, { ok: false, failure: { code: "read-failed", read: { code: "wrong-password" } } });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.read["wrong-password"]}`); });
    expect(view.lines()[1]).toContain(RESTORE_TEXTS.askPassword);
    view.settle();
    await scanWith(view, { ok: false, failure: { code: "read-failed", read: { code: "unreadable", errno: "ENOENT" } } });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(" Could not read the backup file (ENOENT)."); });
    expect(view.lines()[2]).toBe("│ b.jbk_                                                                       │");
    view.settle();
    await typeFile(view, "");
    await scanWith(view, { ok: false, failure: { code: "read-failed", read: { code: "not-backup" } } });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.read["not-backup"]}`); });
    expect(view.lines()[1]).toContain(RESTORE_TEXTS.askFile);
    expect(secretShown(view)).toBe(false);
  });

  it("checks each project's folder once, after the scan, and goes back to the password, empty, on Escape from the list", async () => {
    const view = drawRestore({ existing: ["/work/app"] });
    await openList(view, scanOf([project("/work/app"), project("/old/place")]));
    expect(view.folderExists.mock.calls).toEqual([["/work/app"], ["/old/place"]]);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[1]).toContain(RESTORE_TEXTS.askPassword); });
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    await settleLoop();
    expect(view.folderExists).toHaveBeenCalledTimes(2);
    expect(secretShown(view)).toBe(false);
  });
});
