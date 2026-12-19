import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press } from "../../../../../test/tui-fixtures.js";
import { APP, drawList, drawRestore, openList, project, scanOf } from "../../../../../test/restore-fixtures.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

describe("RestoreScreen, another folder", () => {
  it("opens the field for a project whose folder is not here on Space, holding its folder, and checks it once an existing folder is accepted", async () => {
    const view = await drawList();
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => {
      expect(view.lines().slice(0, 5)).toEqual([
        "╭─ Restore · b.jbk ────────────────────────────────────────────────────────────╮",
        "│ Restore this project into another folder (absolute, or ~/):                  │",
        "│ /old/place_                                                                  │",
        "╰──────────────────────────────────────────────────────────────────────────────╯",
        " Project: /old/place",
      ]);
    });
    expect(view.lines().at(-1)).toBe(" enter use folder · esc back");
    await press(view.stdin, BACKSPACE.repeat(10), "/work/new", ENTER);
    await vi.waitFor(() => { expect(view.lines()[3]).toBe("│ ❯ [x] /old/place as /work/new: 1 session, 2.5 MB                             │"); });
    expect(view.folderExists).toHaveBeenLastCalledWith("/work/new");
  });

  it("refuses a relative folder, an empty one, and one that does not exist, with one fixed text, and keeps the field open; Escape closes it unchecked", async () => {
    const view = await drawList();
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.askTarget); });
    for (const typed of ["work/new", "", "/not/here"]) {
      await press(view.stdin, BACKSPACE.repeat(12), typed, ENTER);
      await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(` ${RESTORE_TEXTS.badTarget}`); });
      expect(view.frame()).toContain(RESTORE_TEXTS.askTarget);
      await press(view.stdin, "x"); // Typing clears the text.
      await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(""); });
    }
    expect(view.folderExists).toHaveBeenLastCalledWith("/not/here");
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[3]).toBe("│ ❯ [ ] /old/place: 1 session, 2.5 MB, folder not found                        │"); });
  });

  it("edits the folder of any row with `e`, takes `~/`, leaves its check as it is, and drops the other folder when its own is typed back", async () => {
    const view = await drawList();
    await press(view.stdin, "e");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ /work/app_                                                                   │"); });
    await press(view.stdin, BACKSPACE.repeat(9), "~/../../work/new", ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [ ] /work/app as /work/new: 2 sessions, 1.5 KB                             │"); });
    await press(view.stdin, "e");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ /work/new_                                                                   │"); });
    await press(view.stdin, BACKSPACE.repeat(3), "app", ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │"); });
  });
});

describe("RestoreScreen, a narrow terminal", () => {
  it.each([[60], [39], [30]])("cuts every line to %i columns, never wraps, keeps the counts and the note of each row, and drops the frame below 40", async (width) => {
    const view = drawRestore({ width, existing: ["/work/app"] });
    await openList(view, scanOf([APP, project("/old/a/rather/long/folder/name/here", { sessions: 1 })]));
    for (const line of view.lines()) expect([...line].length, line).toBeLessThanOrEqual(width);
    expect((view.lines()[0] ?? "").startsWith("╭")).toBe(width >= 40);
    const row = view.lines().filter((line) => line.includes("[ ] "))[1] ?? "";
    expect(row).toContain(", folder not found");
    if (width >= 60) expect(row).toContain("1 session, 1.5 KB, folder not found");
    // `e` goes first, then the movement keys, on a line too narrow for all; Space and Escape stay.
    expect(view.lines().at(-1)).toContain("space check · ");
    expect(view.lines().at(-1)).toContain("esc back");
    expect(view.lines().at(-1)).not.toContain("enter");
  });
});
