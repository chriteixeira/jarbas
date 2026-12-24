import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, press, settleLoop, spinning } from "../../../../../test/tui-fixtures.js";
import { HOME, SECRET } from "../../../../../test/restore-fixtures.js";
import { CLAUDE_ONLY, SUMMARY, drawCreate, openQuestion, secretShown, startWrite } from "../../../../../test/create-fixtures.js";
import type { CreateFailure } from "../../../../backup/create.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { BUSY_TEXTS } from "../../../lib/status-texts.js";
import { CREATE_TEXTS } from "./create-texts.js";

afterEach(() => { cleanup(); });

const blank = (count: number): string[] => Array.from({ length: count }, () => "");

describe("CreateScreen, the question and the write", () => {
  it("asks first, saying to close the CLIs and that a lost password cannot be recovered; No and Escape go back to an empty second password", async () => {
    const view = drawCreate();
    await openQuestion(view);
    expect(view.lines().slice(0, 12)).toEqual([
      " Create a backup",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  Close the coding agent CLIs first.                                  │",
      " │                                                                      │",
      " │  Their databases may be mid-write while they run.                    │",
      " │  A lost password cannot be recovered: nobody can open the backup     │",
      " │  without it, Jarbas included.                                        │",
      " │                                                                      │",
      " │  Write the backup now?                                               │",
      " │                                                                      │",
      " │   ❯ Yes      No                                                      │",
    ]);
    expect(view.lines().at(-1)).toBe(" ←→ choose · enter confirm · esc back");
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.askAgain); });
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    view.settle();
    await press(view.stdin, SECRET, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.confirm.question); });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.askAgain); });
    await settleLoop();
    expect(view.create).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
    expect(secretShown(view)).toBe(false);
  });

  it("writes on Yes, busy with the spinner and only Escape, once for a double Enter, with the file and the password, and the file as typed in the panel", async () => {
    const view = drawCreate();
    await openQuestion(view);
    await press(view.stdin, ENTER, ENTER);
    await vi.waitFor(() => { expect(view.writes).toHaveLength(1); });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toMatch(spinning(BUSY_TEXTS.writing)); });
    expect(view.lines().slice(0, 4)).toEqual([
      "╭─ Create a backup · jarbas-backup-2026-12-24.jbk ─────────────────────────────╮",
      "│ The backup file:                                                             │",
      "│ ~/jarbas-backup-2026-12-24.jbk                                               │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
    ]);
    expect(view.lines().at(-1)).toBe(" esc cancel");
    expect(view.writes[0]?.file).toBe(`${HOME}/jarbas-backup-2026-12-24.jbk`);
    expect(view.writes[0]?.password).toBe(SECRET);
    await press(view.stdin, "x", ENTER); // Ignored while busy.
    await settleLoop();
    expect(view.create).toHaveBeenCalledOnce();
    expect(secretShown(view)).toBe(false);
  });

  it("stops the write on Escape with the CLI's fixed text, then Escape goes back to the file with the path kept", async () => {
    const view = drawCreate();
    await startWrite(view);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.create.interrupted}`); });
    expect(view.writes[0]?.signal.aborted).toBe(true);
    expect(view.lines().at(-1)).toBe(" esc back");
    expect(view.onClose).not.toHaveBeenCalled();
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ~/jarbas-backup-2026-12-24.jbk_                                              │"); });
    expect(view.onClose).not.toHaveBeenCalled();
    view.settle();
    await press(view.stdin, ENTER); // The file step again: its Enter checks once more, and the password is asked from the start.
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.askPassword); });
    expect(view.lines()[2]).toBe("│ _                                                                            │");
  });

  it("shows what the backup holds, a line per store as the CLI prints it, the written line, and the disclaimer; Escape goes back to Settings", async () => {
    const view = drawCreate();
    await startWrite(view);
    view.writes[0]?.answer({ ok: true, summary: SUMMARY });
    await vi.waitFor(() => {
      expect(view.lines()).toEqual([
        "╭─ Create a backup · jarbas-backup-2026-12-24.jbk ─────────────────────────────╮",
        "│ What the backup holds:                                                       │",
        "│ Claude Code: 12 files, 3.4 MB, 1 skipped                                     │",
        "│ Codex: 5 files, 120.0 KB                                                     │",
        "│ OpenCode: no files                                                           │",
        "│ Jarbas: 2 files, 900 B                                                       │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
        " Backup written: 3.1 MB, jarbas-backup-2026-12-24.jbk",
        " The backup also holds files of Codex and Jarbas.",
        " Only Claude Code sessions can be restored for now.",
        ...blank(12),
        "",
        " esc back",
      ]);
    });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
    expect(secretShown(view)).toBe(false);
  });

  it("has no disclaimer when every store with files can be restored", async () => {
    const view = drawCreate();
    await startWrite(view);
    view.writes[0]?.answer({ ok: true, summary: CLAUDE_ONLY });
    await vi.waitFor(() => { expect(view.lines()[7]).toBe(" Backup written: 2.5 KB, jarbas-backup-2026-12-24.jbk"); });
    expect(view.lines()[8]).toBe("");
    expect(view.frame()).not.toContain("restored");
  });

  it("scrolls a result taller than its window with j and k, and lists scroll only then", async () => {
    const view = drawCreate({ height: 11 });
    await startWrite(view);
    view.writes[0]?.answer({ ok: true, summary: SUMMARY });
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" esc back · ↑↓ jk scroll"); });
    const rows = (): string[] => view.lines().filter((line) => /(Claude Code|Codex|OpenCode|Jarbas): /.test(line));
    expect(rows()[0]).toContain("Claude Code:");
    view.settle();
    await press(view.stdin, "j", "j"); // The window holds three of the four stores: the second `j` stops at the last one.
    await vi.waitFor(() => { expect(rows()[0]).toContain("Codex:"); });
    expect(rows().at(-1)).toContain("Jarbas:");
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(rows()[0]).toContain("Claude Code:"); });
  });

  const failures: [CreateFailure, string][] = [
    [{ code: "read-failed", errno: "EIO" }, "Could not read a session file (EIO). No backup was written."],
    [{ code: "write-failed", errno: "ENOSPC" }, "Could not write the backup file (ENOSPC). No backup was written."],
    [{ code: "write-failed" }, "Could not write the backup file. No backup was written."],
    [{ code: "exists" }, BACKUP_TEXTS.create.exists],
    [{ code: "partial-exists" }, BACKUP_TEXTS.create["partial-exists"]],
    [{ code: "no-folder" }, BACKUP_TEXTS.create["no-folder"]],
    [{ code: "inside-source" }, BACKUP_TEXTS.create["inside-source"]],
    [{ code: "empty" }, BACKUP_TEXTS.create.empty],
  ];
  it.each(failures)("shows the failure %o with the CLI's fixed text, and Escape goes back to the file with the path kept", async (failure, text) => {
    const view = drawCreate();
    await startWrite(view);
    view.writes[0]?.answer({ ok: false, failure });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${text}`); });
    expect(view.lines()[2]).toBe("│ ~/jarbas-backup-2026-12-24.jbk                                               │");
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ~/jarbas-backup-2026-12-24.jbk_                                              │"); });
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("drops a check's answer that comes after the line changed: the page stays on the file as it is now", async () => {
    const view = drawCreate();
    let answer: (refused: CreateFailure | undefined) => void = () => undefined;
    view.check.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.check).toHaveBeenCalledOnce(); });
    await press(view.stdin, "x");
    await vi.waitFor(() => { expect(view.lines()[2]).toContain(".jbkx_"); });
    answer(undefined);
    await settleLoop();
    expect(view.frame()).toContain(CREATE_TEXTS.askFile);
    expect(view.frame()).not.toContain(CREATE_TEXTS.askPassword);
  });
});
