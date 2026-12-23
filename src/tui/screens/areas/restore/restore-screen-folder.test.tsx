import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press, settleLoop } from "../../../../../test/tui-fixtures.js";
import { APP, blank, drawList, drawRestore, openList, project, scanOf } from "../../../../../test/restore-fixtures.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

/** A card line at 80 columns: the indent, the border and its padding, the text, and the border. */
const card = (text: string): string => ` │  ${text}`.padEnd(72) + "│";
const TOP = ` ╭${"─".repeat(70)}╮`;
const BOTTOM = ` ╰${"─".repeat(70)}╯`;

describe("RestoreScreen, the folder dialog", () => {
  it("opens on Space for a project whose folder is not here and nothing was found, on the typed line inside the dialog, and checks it once an existing folder is accepted", async () => {
    const view = await drawList();
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => {
      expect(view.lines()).toEqual([
        " Restore",
        "",
        TOP,
        card("/old/place"),
        card(""),
        card(RESTORE_TEXTS.intoFolder),
        card("❯ /old/place_"),
        BOTTOM,
        ...blank(15),
        " enter use folder · tab complete · esc back",
      ]);
    });
    view.settle();
    await press(view.stdin, BACKSPACE.repeat(10), "/work/new", ENTER);
    await vi.waitFor(() => { expect(view.lines()[3]).toBe("│ ❯ [x] /old/place as /work/new: 1 session, 2.5 MB                             │"); });
    expect(view.folderExists).toHaveBeenLastCalledWith("/work/new");
  });

  it("refuses a relative folder, an empty one, and one that does not exist, with one fixed text in the dialog, and keeps the line open; Escape closes it unchecked", async () => {
    const view = await drawList();
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    view.settle();
    for (const typed of ["work/new", "", "/not/here"]) {
      await press(view.stdin, BACKSPACE.repeat(12), typed, ENTER);
      await vi.waitFor(() => { expect(view.lines()[7]).toBe(card(RESTORE_TEXTS.badTarget)); });
      expect(view.lines()[6]).toBe(card(`❯ ${typed}_`));
      await press(view.stdin, "x"); // Typing clears the text.
      await vi.waitFor(() => { expect(view.lines()[7]).toBe(BOTTOM); });
    }
    expect(view.folderExists).toHaveBeenLastCalledWith("/not/here");
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[3]).toBe("│ ❯ [ ] /old/place: 1 session, 2.5 MB, folder not found                        │"); });
  });

  it("opens with `e` on a project whose folder is here, on keeping it, with the line to type another; Escape goes back from the typed line, then out", async () => {
    const view = await drawList();
    await press(view.stdin, "e");
    await vi.waitFor(() => {
      expect(view.lines().slice(0, 9)).toEqual([
        " Restore", "", TOP, card("/work/app"), card(""), card(RESTORE_TEXTS.intoFolder), card(`❯ ${RESTORE_TEXTS.keepOriginal}`), card(`  ${RESTORE_TEXTS.typeAnother}`), BOTTOM,
      ]);
    });
    expect(view.lines().at(-1)).toBe(" enter choose · esc back · ↑↓ jk move");
    view.settle();
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => { expect(view.lines()[7]).toBe(card("❯ /work/app_")); });
    expect(view.lines()[6]).toBe(card(`  ${RESTORE_TEXTS.keepOriginal}`));
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[7]).toBe(card(`❯ ${RESTORE_TEXTS.typeAnother}`)); });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [ ] /work/app: 2 sessions, 1.5 KB                                          │"); });
  });

  it("takes `~/` and leaves the check as it is; opened again it is on the typed line, and keeping the original folder drops the other one", async () => {
    const view = await drawList();
    await press(view.stdin, " ", "e");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.keepOriginal); });
    view.settle();
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => { expect(view.lines()[7]).toBe(card("❯ /work/app_")); });
    await press(view.stdin, BACKSPACE.repeat(9), "~/../../work/new", ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app as /work/new: 2 sessions, 1.5 KB                             │"); });
    view.settle();
    await press(view.stdin, "e");
    await vi.waitFor(() => { expect(view.lines()[7]).toBe(card(`❯ ${RESTORE_TEXTS.typeAnother}`)); });
    view.settle();
    await press(view.stdin, "k", ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] /work/app: 2 sessions, 1.5 KB                                          │"); });
  });
});

describe("RestoreScreen, Tab in the typed folder", () => {
  /** The list over one project whose folder is not here, its dialog open on the typed line, emptied and holding `typed`. */
  async function typing(typed: string, folders: Record<string, string[]>) {
    const view = drawRestore({ folders });
    await openList(view, scanOf([project("/old/app")]));
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.frame()).toContain("❯ /old/app_"); });
    view.settle();
    await press(view.stdin, BACKSPACE.repeat(8), typed);
    await vi.waitFor(() => { expect(view.lines()[6]).toBe(card(`❯ ${typed}_`)); });
    return view;
  }

  it("completes the one folder that starts with the typed name, with a slash, listing only its parent", async () => {
    const view = await typing("~/Pro", { "/home/me": ["Projects", "Pictures", "work"] });
    await press(view.stdin, "\t");
    await vi.waitFor(() => { expect(view.lines()[6]).toBe(card("❯ ~/Projects/_")); });
    expect(view.listFolders.mock.calls).toEqual([["/home/me"]]);
  });

  it("completes up to the start several folders share, and adds nothing more on a second Tab", async () => {
    const view = await typing("/work/pr", { "/work": ["project-a", "project-b", "other"] });
    await press(view.stdin, "\t");
    await vi.waitFor(() => { expect(view.lines()[6]).toBe(card("❯ /work/project-_")); });
    await press(view.stdin, "\t");
    await vi.waitFor(() => { expect(view.listFolders).toHaveBeenCalledTimes(2); });
    await settleLoop();
    expect(view.lines()[6]).toBe(card("❯ /work/project-_"));
  });

  it("offers hidden folders only for a name that starts with a dot, and changes nothing where the parent cannot be listed or has no such folder", async () => {
    const view = await typing("~/c", { "/home/me": [".config", "code"] });
    await press(view.stdin, "\t");
    await vi.waitFor(() => { expect(view.lines()[6]).toBe(card("❯ ~/code/_")); });
    await press(view.stdin, BACKSPACE.repeat(5), ".c", "\t");
    await vi.waitFor(() => { expect(view.lines()[6]).toBe(card("❯ ~/.config/_")); });
    await press(view.stdin, "nothing/x", "\t");
    await vi.waitFor(() => { expect(view.listFolders).toHaveBeenLastCalledWith("/home/me/.config/nothing"); });
    await settleLoop();
    expect(view.lines()[6]).toBe(card("❯ ~/.config/nothing/x_"));
  });

  it("lists nothing for a name with no slash or a relative folder", async () => {
    const view = await typing("work", {});
    await press(view.stdin, "\t");
    await settleLoop();
    expect(view.lines()[6]).toBe(card("❯ work_"));
    expect(view.listFolders).not.toHaveBeenCalled();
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
    // `f` goes first, then `e`, then the movement keys, on a line too narrow for all; Space and Escape stay.
    expect(view.lines().at(-1)).toContain("space check · ");
    expect(view.lines().at(-1)).toContain("esc back");
    expect(view.lines().at(-1)).not.toContain("enter");
  });

  it.each([[39], [30]])("draws the question, the folder dialog, and the button within %i columns, without a border", async (width) => {
    const view = drawRestore({ width, existing: ["/work/app"] });
    await openList(view, scanOf([APP, project("/old/a/rather/long/folder/name/here", { sessions: 1 })]), { ask: true });
    const fits = (): void => { for (const line of view.lines()) expect([...line].length, line).toBeLessThanOrEqual(width); };
    fits();
    expect(view.frame()).not.toContain("╭");
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.frame()).toContain("[ ] "); });
    view.settle();
    await press(view.stdin, " ", "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder.slice(0, width - 2)); });
    fits();
    expect(view.frame()).not.toContain("╭");
    expect(view.lines()[2]).toMatch(/^ (\/old\/a|…).*\/folder\/name\/here$/); // The folder is cut from its start.
    expect(view.frame()).toMatch(/❯ .*here_/);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain("[ Restore 1 project ]".slice(0, width - 5)); });
    fits();
  });
});
