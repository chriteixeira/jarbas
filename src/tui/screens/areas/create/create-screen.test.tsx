import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press, settleLoop } from "../../../../../test/tui-fixtures.js";
import { CWD, HOME, SECRET } from "../../../../../test/restore-fixtures.js";
import { SUGGESTED, acceptFile, drawCreate, secretShown, typeFirst } from "../../../../../test/create-fixtures.js";
import type { CreateFailure } from "../../../../backup/create.js";
import { BACKUP_TEXTS } from "../../../../backup/texts.js";
import { CREATE_TEXTS } from "./create-texts.js";

afterEach(() => { cleanup(); });

const blank = (count: number): string[] => Array.from({ length: count }, () => "");

describe("CreateScreen, the file", () => {
  it("draws, at 80 by 24, the panel with the title, what to type, and the field holding a name for today with its cursor, then the hints", () => {
    const view = drawCreate();
    expect(view.lines()).toEqual([
      "╭─ Create a backup ────────────────────────────────────────────────────────────╮",
      "│ Path of the new backup file (from this folder, or ~/ for your home):         │",
      "│ ~/jarbas-backup-2026-12-24.jbk_                                              │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      ...blank(18),
      "",
      " enter next · esc back",
    ]);
  });

  it("takes Backspace, a paste, and `q` and digits as letters", async () => {
    const view = drawCreate();
    await press(view.stdin, BACKSPACE.repeat(4), "q1", BACKSPACE, "z");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ~/jarbas-backup-2026-12-24qz_                                                │"); });
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.check).not.toHaveBeenCalled();
  });

  it("refuses Enter with nothing typed, with one fixed text, and the text goes with the next key", async () => {
    const view = drawCreate();
    await press(view.stdin, BACKSPACE.repeat(SUGGESTED.length), ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${CREATE_TEXTS.noFile}`); });
    await press(view.stdin, "x");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(""); });
    expect(view.check).not.toHaveBeenCalled();
  });

  it("goes back to Settings on Escape from the first step", async () => {
    const view = drawCreate();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
  });

  it("checks the file as typed from home, from the folder Jarbas runs in, and as an absolute path, once for a double Enter", async () => {
    const view = drawCreate();
    await press(view.stdin, ENTER, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain(CREATE_TEXTS.askPassword); });
    expect(view.check.mock.calls).toEqual([[`${HOME}/jarbas-backup-2026-12-24.jbk`]]);
    cleanup();
    for (const [typed, file] of [["b.jbk", `${CWD}/b.jbk`], ["/data/b.jbk", "/data/b.jbk"], ["  ~/x/../b.jbk ", `${HOME}/b.jbk`]]) {
      const other = drawCreate();
      await acceptFile(other, typed);
      expect(other.check.mock.calls, typed).toEqual([[file]]);
      cleanup();
    }
  });

  const refusals: [CreateFailure["code"], string][] = [
    ["exists", BACKUP_TEXTS.create.exists],
    ["partial-exists", BACKUP_TEXTS.create["partial-exists"]],
    ["no-folder", BACKUP_TEXTS.create["no-folder"]],
    ["inside-source", BACKUP_TEXTS.create["inside-source"]],
    ["empty", BACKUP_TEXTS.create.empty],
  ];
  it.each(refusals)("refuses a file the checks answer %s with the CLI's fixed text, stays on the file as typed, and asks for no password", async (code, text) => {
    const view = drawCreate({ refused: { [`${CWD}/b.jbk`]: { code } as CreateFailure } });
    await press(view.stdin, BACKSPACE.repeat(SUGGESTED.length), "b.jbk", ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${text}`); });
    expect(view.lines()[1]).toContain(CREATE_TEXTS.askFile);
    expect(view.lines()[2]).toBe("│ b.jbk_                                                                       │");
    view.settle();
    await press(view.stdin, "x"); // The text goes with the next key, and the field takes it.
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ b.jbkx_                                                                      │"); });
    expect(view.lines().at(-2)).toBe("");
  });
});

describe("CreateScreen, the passwords", () => {
  it("asks for the password with the file's name in the border, draws one mark per character and never the password, and goes back to the file as typed", async () => {
    const view = drawCreate();
    await acceptFile(view, "~/backups/b.jbk");
    for (const key of "hunter2") view.stdin.write(key);
    await vi.waitFor(() => {
      expect(view.lines().slice(0, 4)).toEqual([
        "╭─ Create a backup · b.jbk ────────────────────────────────────────────────────╮",
        "│ Password for the backup:                                                     │",
        "│ *******_                                                                     │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
      ]);
    });
    expect(view.lines().at(-1)).toBe(" enter next · esc back");
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ~/backups/b.jbk_                                                             │"); });
    expect(view.frames.some((frame) => frame.includes("hunter2"))).toBe(false);
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("refuses a password shorter than the CLI accepts with the fixed text, and stays", async () => {
    const view = drawCreate();
    await acceptFile(view);
    await press(view.stdin, "short", ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.tooShort}`); });
    expect(view.lines()[1]).toContain(CREATE_TEXTS.askPassword);
    expect(view.lines()[2]).toBe("│ *****_                                                                       │");
  });

  it("asks for the password again, masked, and Escape there goes back to an empty first password", async () => {
    const view = drawCreate();
    await acceptFile(view);
    await typeFirst(view);
    await press(view.stdin, "abc");
    await vi.waitFor(() => {
      expect(view.lines().slice(0, 4)).toEqual([
        "╭─ Create a backup · jarbas-backup-2026-12-24.jbk ─────────────────────────────╮",
        "│ Type the password again:                                                     │",
        "│ ***_                                                                         │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
      ]);
    });
    expect(view.lines().at(-1)).toBe(" enter next · esc back");
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[1]).toContain(CREATE_TEXTS.askPassword); });
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    expect(secretShown(view)).toBe(false);
  });

  it("goes back to an empty first password with the fixed text when the two do not match, and asks again", async () => {
    const view = drawCreate();
    await acceptFile(view);
    await typeFirst(view);
    await press(view.stdin, `${SECRET}x`, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${BACKUP_TEXTS.mismatch}`); });
    expect(view.lines()[1]).toContain(CREATE_TEXTS.askPassword);
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    view.settle();
    await typeFirst(view); // The first password is asked again from the start.
    await settleLoop();
    expect(view.create).not.toHaveBeenCalled();
    expect(secretShown(view)).toBe(false);
  });
});
