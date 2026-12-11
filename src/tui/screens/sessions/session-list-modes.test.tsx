import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import { BOUNDARY_HEIGHTS, ENTER, KITTY, entry, layoutLines, press } from "../../../../test/tui-fixtures.js";
import { SEARCH_KEYS, BUSY_KEYS, sessions, draw } from "../../../../test/session-list-fixtures.js";
import { screenLayout } from "../../lib/layout.js";
import { openTargets } from "./open-targets.js";
import type { OpenTarget } from "./open-targets.js";
import type { SessionListProps } from "./session-list.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

describe("SessionList with the Open in menu", () => {
  const TARGETS: OpenTarget[] = openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" });
  const MENU_KEYS = " enter open · 1-9 pick · esc close · ↑↓ jk move";

  function drawWithMenu(props: Partial<SessionListProps> = {}) {
    const menu = { targets: TARGETS, onPick: vi.fn(), onClose: vi.fn() };
    return { ...draw({ menu, height: 24, ...props }), menu };
  }

  it("calls onOpenMenu with the selected session on o, and only in the list", async () => {
    const view = draw();
    await press(view.stdin, "j", "o");
    await vi.waitFor(() => { expect(view.onOpenMenu).toHaveBeenCalledOnce(); });
    expect(view.onOpenMenu.mock.calls[0]?.[0].title).toBe("Session 02");
    expect(view.onOpen).not.toHaveBeenCalled();
    await press(view.stdin, "/", "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("/o_"); });
    expect(view.onOpenMenu).toHaveBeenCalledOnce();
  });

  it("does not call onOpenMenu on o when there is no session", async () => {
    const view = draw({ entries: [] });
    await press(view.stdin, "o", "r"); // The sync on `r` is the positive marker: the `o` before it was handled and did nothing.
    await vi.waitFor(() => { expect(view.onReload).toHaveBeenCalledOnce(); });
    expect(view.onOpenMenu).not.toHaveBeenCalled();
  });

  it("shows the menu where the Details box was, with the menu's keys, and turns the list's keys off", async () => {
    const view = drawWithMenu();
    expect(view.frame()).toContain("╭─ Open in ");
    expect(view.frame()).not.toContain("Details");
    expect(view.lines().at(-1)).toBe(MENU_KEYS);
    await press(view.stdin, "j", "q", "r", "/", "a", ENTER);
    await vi.waitFor(() => { expect(view.menu.onClose).toHaveBeenCalledOnce(); });
    expect(view.selected()).toContain("Session 01");
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it("gives the list the lines the menu leaves: two fewer than the Details box leaves, with six targets", () => {
    expect(drawWithMenu({ entries: sessions(30) }).frame()).toContain("Session 10");
    expect(drawWithMenu({ entries: sessions(30) }).frame()).not.toContain("Session 11");
    expect(draw({ entries: sessions(30), height: 24 }).frame()).not.toContain("Session 13");
  });

  it("shows the busy hint instead of the menu's while the shell is busy", () => {
    expect(drawWithMenu({ active: false }).lines().at(-1)).toBe(BUSY_KEYS);
  });

  it("shows only esc cancel while the shell is busy with work Escape cancels", () => {
    expect(draw({ active: false, cancel: true }).lines().at(-1)).toBe(" esc cancel");
  });

  // One width, the narrowest: a line that is too wide wraps there and breaks the line count too. The layout values per height are `layout.test.ts`; the wide width is drawn by the other menu tests.
  it("lays out the boundary heights with the menu open in exactly that many lines at width 20, nothing overlapping", { timeout: 20_000 }, () => {
    const width = 20;
    const status = "the status";
    for (const height of BOUNDARY_HEIGHTS) {
      const view = drawWithMenu({ entries: sessions(30), height, width, status });
      const lines = view.lines();
      const layout = screenLayout(height, TARGETS.length);
      if (height === 0) {
        expect(view.frame().trim()).toBe("");
      } else {
        expect(lines, `height ${height}`).toHaveLength(height);
        expect(layoutLines(layout)).toBe(height);
      }
      for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(width);
      const text = view.frame();
      // Each part is drawn exactly as often as the layout says, so no two parts share a line.
      expect(lines.filter((line) => /(^|│ )[> ] [1-6] (Here, |New tmux |New iTerm2 )/.test(line)), `menu lines at ${height}`).toHaveLength(layout.menuRows);
      expect(text.includes("╭─ Open in"), `menu frame at ${height}`).toBe(layout.menuFrame);
      expect(text.includes("Details"), `details at ${height}`).toBe(false);
      expect(text.includes(status), `status at ${height}`).toBe(layout.status);
      expect(lines.some((line) => line.startsWith("╭") && !line.includes("Open in")), `borders at ${height}`).toBe(layout.borders);
      expect(text.includes("Date"), `header at ${height}`).toBe(layout.header);
      expect(lines.filter((line) => line.includes("17/11/26")), `rows at ${height}`).toHaveLength(layout.rows);
      if (layout.hints) expect(lines.at(-1)).toContain("enter open");
      view.unmount();
    }
  });

  it("keeps the selected target on screen when only one menu line fits", async () => {
    const view = drawWithMenu({ height: 2 });
    expect(view.lines()).toHaveLength(2);
    expect(view.lines()).toEqual(["> 1 Here, return to Jarbas after", " enter open"].map((line, index) => (index === 1 ? MENU_KEYS : line)));
  });
});

describe("SessionList direct keys", () => {
  it("calls onOpenAndQuit on Ctrl+Enter and onOpenNewTab on Shift+Enter with the selected session", async () => {
    const view = draw();
    await press(view.stdin, "j", KITTY.ctrlEnter, "j", KITTY.shiftEnter);
    await vi.waitFor(() => { expect(view.onOpenNewTab).toHaveBeenCalledOnce(); });
    expect(view.onOpenAndQuit).toHaveBeenCalledOnce();
    expect(view.onOpenAndQuit.mock.calls[0]?.[0].title).toBe("Session 02");
    expect(view.onOpenNewTab.mock.calls[0]?.[0].title).toBe("Session 03");
    expect(view.onOpen).not.toHaveBeenCalled();
  });

  it("never calls them for a plain Enter, in either form", async () => {
    const view = draw();
    await press(view.stdin, ENTER, KITTY.enter);
    await vi.waitFor(() => { expect(view.onOpen).toHaveBeenCalledTimes(2); });
    expect(view.onOpenAndQuit).not.toHaveBeenCalled();
    expect(view.onOpenNewTab).not.toHaveBeenCalled();
  });

  it("does nothing for them with no session to open", async () => {
    const view = draw({ entries: [] });
    await press(view.stdin, KITTY.ctrlEnter, KITTY.shiftEnter, "a");
    await vi.waitFor(() => { expect(view.frame()).toContain("archived shown"); });
    expect(view.onOpenAndQuit).not.toHaveBeenCalled();
    expect(view.onOpenNewTab).not.toHaveBeenCalled();
  });

  it("does not list them in the key hints, which show only keys that work in every terminal", () => {
    expect(draw().lines().at(-1)).not.toMatch(/ctrl\+enter|shift\+enter/);
  });
});

describe("SessionList scope", () => {
  const FOLDER = "/home/me/project/jarbas";
  const scoped = { folder: FOLDER, global: false };
  /** Two sessions in the folder (one in a subfolder), a sibling with a common name start, and two elsewhere. */
  function scopeEntries(): CatalogEntry[] {
    return [
      entry({ title: "Root work", projectPath: FOLDER, native: { updatedAt: "2026-11-24T10:00:00.000Z" } }),
      entry({ title: "Sibling work", projectPath: `${FOLDER}-2`, native: { updatedAt: "2026-11-24T09:00:00.000Z" } }),
      entry({ title: "Nested work", projectPath: `${FOLDER}/packages/ui`, native: { updatedAt: "2026-11-24T08:00:00.000Z" } }),
      entry({ title: "Other work", projectPath: "/home/me/other", native: { updatedAt: "2026-11-24T07:00:00.000Z" } }),
      entry({ title: "Api work", projectPath: "/work/api", native: { updatedAt: "2026-11-24T06:00:00.000Z" } }),
    ];
  }
  /** Tall enough for five rows and no Details box. */
  const show = (props: Partial<SessionListProps>) => draw({ height: 12, ...props });
  const titlesShown = (view: { content: () => string[] }): string[] =>
    view.content().filter((line) => /work/.test(line) && /^[❯ ] /.test(line)).map((line) => /(\w+ work)/.exec(line)?.[1] ?? "");

  it("shows the folder with the home as ~ in the Sessions title, and the position within the scope", () => {
    const view = draw({ entries: scopeEntries(), scope: scoped });
    expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 1\/2 ─╮$/);
    expect(titlesShown(view)).toEqual(["Root work", "Nested work"]);
  });

  it("says all in the title and counts every session while global", () => {
    const view = draw({ entries: scopeEntries(), scope: { ...scoped, global: true } });
    expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/5 ─╮$/);
  });

  it("hints s global while scoped and s scoped while global", async () => {
    const view = draw({ entries: scopeEntries(), scope: scoped, width: 100 });
    expect(view.lines().at(-1)).toContain("a archived · s global · r sync");
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("a archived · s scoped · r sync"); });
  });

  it("switches between the scope folder and the whole machine with s", async () => {
    const view = show({ entries: scopeEntries(), scope: scoped });
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/5 ─╮$/);
      expect(titlesShown(view)).toEqual(["Root work", "Sibling work", "Nested work", "Other work", "Api work"]);
    });
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 1\/2 ─╮$/);
    });
  });

  it("started global, s goes to the scope folder and back", async () => {
    const view = draw({ entries: scopeEntries(), scope: { ...scoped, global: true } });
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 1\/2 ─╮$/); });
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/5 ─╮$/); });
  });

  it("keeps the kept search and the archived toggle when it switches", async () => {
    const items = [...scopeEntries(), entry({ title: "Old work", projectPath: FOLDER, archived: true, native: { updatedAt: "2026-11-20T00:00:00.000Z" } })];
    const view = draw({ entries: items, scope: scoped });
    await press(view.stdin, "a", "/", "w", "o", "r", "k", ENTER);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: work {2}archived shown {2}1\/3 ─╮$/); });
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ search: work {2}archived shown {2}1\/6 ─╮$/); });
  });

  it("keeps the selection on the same session when it is still shown", async () => {
    const view = draw({ entries: scopeEntries(), scope: scoped });
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Nested work"); });
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toContain("all");
      expect(view.selected()).toContain("Nested work");
      expect(view.lines()[0]).toMatch(/3\/5 ─╮$/);
    });
  });

  it("keeps the selection on the first session too, when nothing was moved and the order changes", async () => {
    const items = [
      entry({ title: "Elsewhere newest", projectPath: "/work/api", native: { updatedAt: "2026-11-25T00:00:00.000Z" } }),
      entry({ title: "Here work", projectPath: FOLDER, native: { updatedAt: "2026-11-24T00:00:00.000Z" } }),
    ];
    const view = draw({ entries: items, scope: scoped });
    expect(view.selected()).toContain("Here work");
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toContain("all");
      expect(view.selected()).toContain("Here work");
      expect(view.lines()[0]).toMatch(/2\/2 ─╮$/);
    });
  });

  it("selects the first row when the selected session is no longer shown", async () => {
    const view = draw({ entries: scopeEntries(), scope: { ...scoped, global: true } });
    await press(view.stdin, "j", "j", "j", "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Api work"); });
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 1\/2 ─╮$/);
      expect(view.selected()).toContain("Root work");
    });
  });

  it("ends in the original view when two s presses arrive before the next render", async () => {
    const view = show({ entries: scopeEntries(), scope: scoped });
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Nested work"); });
    view.stdin.write("s");
    view.stdin.write("s");
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 2\/2 ─╮$/);
      expect(view.selected()).toContain("Nested work");
    });
    // A third press, on its own, switches again, so the pair really cancelled.
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 3\/5 ─╮$/); });
  });

  it.each([
    ["scoped to global", { folder: FOLDER, global: false }, "Sibling work", /Sessions · all/],
    ["global to scoped", { folder: FOLDER, global: true }, "Nested work", /Sessions · ~\/project\/jarbas/],
  ])("opens the session shown as selected after s and a move, switching from %s", async (_name, start, title, header) => {
    const items = scopeEntries();
    const view = show({ entries: items, scope: start });
    await press(view.stdin, "s", "j");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(header);
      expect(view.selected()).toContain(title);
    });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpen).toHaveBeenCalledOnce(); });
    expect(view.onOpen).toHaveBeenCalledWith(items.find((item) => item.title === title));
  });

  it("takes s as text while searching, and does not switch", async () => {
    const view = draw({ entries: [entry({ title: "Sessions page", projectPath: FOLDER }), entry({ title: "Other", projectPath: "/work/api" })], scope: scoped, status: "" });
    await press(view.stdin, "/", "s");
    await vi.waitFor(() => { expect(view.frame()).toContain("/s_"); });
    expect(view.lines()[0]).toContain("~/project/jarbas");
    expect(view.lines().at(-1)).toBe(SEARCH_KEYS);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: s {2}1\/1 ─╮$/); });
    expect(view.lines()[0]).toContain("~/project/jarbas");
  });

  it("ignores s while the shell is busy and while the menu is open", async () => {
    const busy = draw({ entries: scopeEntries(), scope: scoped, active: false });
    await press(busy.stdin, "s");
    expect(busy.lines()[0]).toContain("~/project/jarbas");
    const menu = draw({ entries: scopeEntries(), scope: scoped, height: 24, menu: { targets: openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" }), onPick: vi.fn(), onClose: vi.fn() } });
    await press(menu.stdin, "s");
    expect(menu.lines()[0]).toContain("~/project/jarbas");
  });

  it("shows the empty state with the scope in the title when the folder has no sessions", async () => {
    const view = draw({ entries: scopeEntries(), scope: { folder: "/home/me/empty", global: false } });
    expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/empty ─+ 0\/0 ─╮$/);
    expect(view.frame()).toContain("No sessions in this folder. Press s to show all.");
    expect(view.selected()).toBe("");
    await press(view.stdin, "s");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/5 ─╮$/);
      expect(view.frame()).not.toContain("No sessions in this folder");
    });
  });

  it("empties the list when s leaves nothing to show, with the scope still in the title", async () => {
    const view = draw({ entries: [entry({ title: "Api work", projectPath: "/work/api" })], scope: { folder: "/work/api", global: true } });
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · \/work\/api ─+ 1\/1 ─╮$/); });
    const other = draw({ entries: [entry({ title: "Api work", projectPath: "/work/api" })], scope: { folder: "/home/me/none", global: true } });
    await press(other.stdin, "s");
    await vi.waitFor(() => {
      expect(other.lines()[0]).toMatch(/^╭─ Sessions · ~\/none ─+ 0\/0 ─╮$/);
      expect(other.frame()).toContain("No sessions in this folder. Press s to show all.");
    });
  });

  it("keeps the archived hint when the folder has only archived sessions", () => {
    const view = draw({ entries: [entry({ title: "Old", projectPath: FOLDER, archived: true })], scope: scoped });
    expect(view.frame()).toContain("No sessions to show. Press a to show archived ones.");
  });

  it("keeps the search message when a search matches nothing in the folder", async () => {
    const view = draw({ entries: scopeEntries(), scope: scoped });
    await press(view.stdin, "/", "z", "z", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("No session matches the search."); });
  });

  it("draws every line at the terminal width, whatever the scope", () => {
    for (const width of [20, 30, 40, 60, 80, 100]) {
      const view = draw({ entries: scopeEntries(), scope: scoped, width, height: 24 });
      for (const line of view.lines()) expect(cellWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});
