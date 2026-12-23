import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BACKSPACE, ENTER, ESCAPE, press, settleLoop, spinning } from "../../../../../test/tui-fixtures.js";
import { APP, SECRET, asking, blank, drawRestore, openConfirm, openList, project, scanOf, searchWith, secretShown } from "../../../../../test/restore-fixtures.js";
import { BUSY_TEXTS } from "../../../lib/status-texts.js";
import { RESTORE_TEXTS } from "./restore-texts.js";

afterEach(() => { cleanup(); });

const OWNER = "/Users/x/project/owner";
const BGA = project(`${OWNER}/bga-sample-project`, { sessions: 3 });
const VAULT = project(`${OWNER}/vault`, { sessions: 1 });
const LIB = project("/old/lib", { sessions: 1 });
/** Three projects whose folders are gone (two under the same old parent, one with several folders of its name) and one that is here. */
const MOVED = scanOf([BGA, VAULT, LIB, APP]);
/** The bga project's folder now, the vault one the parent change finds, and the three folders named `lib`. */
const NEW_BGA = "/home/me/Projects/personal/bga-sample-project";
const NEW_VAULT = "/home/me/Projects/personal/vault";
const LIBS = ["/home/me/c/lib", "/home/me/a/lib", "/home/me/x/y/lib"];

/** The page over `MOVED`, at the question, with `/work/app` and the new vault folder on this machine. */
async function drawQuestion(options: Parameters<typeof drawRestore>[0] = {}) {
  const view = drawRestore({ existing: ["/work/app", NEW_VAULT], ...options });
  await openList(view, MOVED, { ask: true });
  return view;
}

/** The list after a search that found the bga folder and the three `lib` folders. */
async function drawSearched(options: Parameters<typeof drawRestore>[0] = {}) {
  const view = await drawQuestion(options);
  await searchWith(view, { "bga-sample-project": [NEW_BGA], lib: LIBS });
  return view;
}

describe("RestoreScreen, the question before the folder search", () => {
  it("asks after the scan, when a folder is not here, saying how many and what the search reads and skips, Yes first", async () => {
    const view = await drawQuestion();
    expect(view.lines()).toEqual([
      " Restore",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  The folders of 3 projects are not on this machine.                  │",
      " │                                                                      │",
      " │  Jarbas reads folder names under your home, 4 levels deep, and       │",
      " │  keeps nothing. It skips hidden folders, Library, node_modules,      │",
      " │  Desktop, Documents, Downloads, Pictures, Music, and Movies.         │",
      " │                                                                      │",
      " │  Look for the project folders on this machine?                       │",
      " │                                                                      │",
      " │   ❯ Yes      No                                                      │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blank(10),
      " ←→ choose · enter confirm · esc back",
    ]);
    expect(view.findFolders).not.toHaveBeenCalled();
  });

  it("does not ask when every folder is here", async () => {
    const view = drawRestore({ existing: ["/work/app"] });
    await openList(view, scanOf([APP]), { ask: true });
    expect(asking(view)).toBe(false);
    expect(view.frame()).toContain(RESTORE_TEXTS.pick);
  });

  it("opens the list on No and on Escape, looking for nothing, and `f` asks again while a folder is still missing", async () => {
    const view = await drawQuestion();
    await press(view.stdin, "n");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    expect(view.lines().at(-1)).toBe(" space check · e folder · f find folders · esc back · ↑↓ jk move");
    view.settle();
    await press(view.stdin, "f");
    await vi.waitFor(() => { expect(asking(view)).toBe(true); });
    view.settle();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.findFolders).not.toHaveBeenCalled();
  });

  it("offers `f` no more once every missing folder has one", async () => {
    const view = drawRestore({ existing: ["/work/app", "/work/new"] });
    await openList(view, scanOf([APP, project("/old/place")]));
    await press(view.stdin, "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    view.settle();
    await press(view.stdin, BACKSPACE.repeat(10), "/work/new", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("/old/place as /work/new"); });
    expect(view.lines().at(-1)).toBe(" space check · e folder · esc back · ↑↓ jk move");
    view.settle();
    await press(view.stdin, "f");
    await settleLoop();
    expect(asking(view)).toBe(false);
  });
});

describe("RestoreScreen, the folder search", () => {
  it("looks on Yes, busy with the spinner and only Escape, for the last name of each missing folder", async () => {
    const view = await drawQuestion();
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toMatch(spinning(BUSY_TEXTS.searching)); });
    expect(view.lines().at(-1)).toBe(" esc cancel");
    expect(view.findFolders).toHaveBeenCalledOnce();
    expect(view.searches[0]?.names).toEqual(["bga-sample-project", "vault", "lib"]);
    await press(view.stdin, "j", " ", "f"); // Ignored while busy.
    await settleLoop();
    expect(view.findFolders).toHaveBeenCalledOnce();
  });

  it("suggests the one folder found, and the one the parent change shows, quietly marked and unchecked; a tie says how many were found", async () => {
    const view = await drawSearched();
    expect(view.lines().slice(0, 8)).toEqual([
      "╭─ Restore · b.jbk ─────────────────────────────────────────── 0 of 4 checked ─╮",
      "│ Check the projects to restore. A file already there is never replaced.       │",
      // A long moved row keeps the old folder's last segment and `as`, then the end of the new folder, so the counts and the mark stay too.
      "│ ❯ [ ] …/bga-sample-project as …ga-sample-project: 3 sessions, 1.5 KB (found) │",
      "│   [ ] …/vault as /home/me/Projects/personal/vault: 1 session, 1.5 KB (found) │",
      "│   [ ] /old/lib: 1 session, 1.5 KB, 3 folders found                           │",
      "│   [ ] /work/app: 2 sessions, 1.5 KB                                          │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
    ]);
    expect(view.lines().at(-1)).toBe(" space check · e folder · esc back · ↑↓ jk move");
    expect(view.folderExists).toHaveBeenCalledWith(NEW_VAULT);
    expect(secretShown(view)).toBe(false);
  });

  it("keeps the old folder's last segment and `as` in a moved row at 60 columns, and cuts as any row one whose new folder would keep under two cells", async () => {
    const view = await drawSearched({ width: 60 });
    expect(view.lines().slice(2, 4)).toEqual([
      "│ ❯ [ ] …al/bga-sample-project: 3 sessions, 1.5 KB (found) │",
      "│   [ ] …/vault as …sonal/vault: 1 session, 1.5 KB (found) │",
    ]);
  });

  it("cancels on Escape: the list opens as it was, nothing found, and `f` asks again", async () => {
    const view = await drawQuestion();
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(view.searches).toHaveLength(1); });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.pick); });
    expect(view.searches[0]?.signal.aborted).toBe(true);
    expect(view.frame()).not.toContain(" as ");
    expect(view.lines()[4]).toContain("/old/lib: 1 session, 1.5 KB, folder not found");
    expect(view.lines().at(-1)).toContain("f find folders");
    expect(view.onClose).not.toHaveBeenCalled();
  });
});

describe("RestoreScreen, a restore after a search", () => {
  it("restores a checked suggestion into the folder found, with the scan object as the scan returned it", async () => {
    const view = await drawSearched();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[2]).toMatch(/^│ ❯ \[x\] .*\(found\) │$/); });
    await openConfirm(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.restores).toHaveLength(1); });
    const request = view.restores[0]?.request;
    expect(request?.scan).toBe(MOVED);
    expect(request?.password).toBe(SECRET);
    expect(request?.selections).toEqual([{ source: "claude-code", key: BGA.key, target: NEW_BGA }]);
    expect(secretShown(view)).toBe(false);
  });
});

describe("RestoreScreen, the folders found in the folder dialog", () => {
  it("lists a tie's folders ranked, then the line to type another, and checks the row with the one chosen, as the user's own", async () => {
    const view = await drawSearched();
    await press(view.stdin, "j", "j", " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    expect(view.lines().slice(3, 11)).toEqual([
      " │  /old/lib                                                            │",
      " │                                                                      │",
      " │  Restore this project into:                                          │",
      " │  ❯ /home/me/a/lib                                                    │",
      " │    /home/me/c/lib                                                    │",
      " │    /home/me/x/y/lib                                                  │",
      " │    Type another folder                                               │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
    ]);
    view.settle();
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => { expect(view.lines()[4]).toBe("│ ❯ [x] /old/lib as /home/me/c/lib: 1 session, 1.5 KB                          │"); });
  });

  it("opens on the suggested folder, and checking a suggested row keeps it", async () => {
    const view = await drawSearched();
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.lines()[2]).toBe("│ ❯ [x] …/bga-sample-project as …ga-sample-project: 3 sessions, 1.5 KB (found) │"); });
    view.settle();
    await press(view.stdin, "e");
    await vi.waitFor(() => { expect(view.frame()).toContain(`❯ ${NEW_BGA}`); });
  });
});

describe("RestoreScreen, a folder given by hand", () => {
  it("suggests, for the other projects under the same old folder, the same place under the new one when it exists", async () => {
    const view = drawRestore({ existing: ["/work/app", "/home/me/code/new-owner", "/home/me/code/new-owner/vault"] });
    await openList(view, scanOf([project(OWNER), VAULT, APP]));
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.intoFolder); });
    view.settle();
    await press(view.stdin, BACKSPACE.repeat(30), "/work/app", ENTER);
    await vi.waitFor(() => { expect(view.lines()[2]).toContain("[x] /Users/x/project/owner as /work/app"); });
    // `/work/app/vault` does not exist: nothing is suggested.
    await settleLoop();
    expect(view.lines()[3]).toContain("folder not found");
    view.settle();
    await press(view.stdin, "e"); // Nothing found and the original folder gone: the dialog opens on the typed line.
    await vi.waitFor(() => { expect(view.frame()).toContain("❯ /work/app_"); });
    view.settle();
    await press(view.stdin, BACKSPACE.repeat(9), "/home/me/code/new-owner", ENTER);
    await vi.waitFor(() => { expect(view.lines()[3]).toContain("vault as /home/me/code/new-owner/vault: 1 session, 1.5 KB (found)"); });
    expect(view.lines()[3]).toContain("[ ]");
  });
});
