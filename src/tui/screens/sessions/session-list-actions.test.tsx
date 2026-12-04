import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, KITTY, entry, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { SEARCH_KEYS, sessions, draw, redraw } from "../../../../test/session-list-fixtures.js";
import { openTargets } from "./open-targets.js";

afterEach(() => { cleanup(); });

describe("SessionList actions", () => {
  it("shows archived sessions after a is pressed and hides them when pressed again", async () => {
    const view = draw({ entries: [entry({ title: "Open one" }), entry({ title: "Old one", archived: true }), entry({ title: "Lost one", missing: true })] });
    expect(view.frame()).not.toContain("Old one");
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("Old one");
      expect(view.frame()).toContain("archived shown");
      expect(view.frame()).not.toContain("Lost one");
    });
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.frame()).not.toContain("Old one");
    });
  });

  it("keeps the selected session selected when archived ones appear above it", async () => {
    const items = [entry({ title: "Hidden first", archived: true }), entry({ title: "Second" }), entry({ title: "Third" })];
    const view = draw({ entries: items });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Third");
    });
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("archived shown");
      expect(view.selected()).toContain("Third");
    });
  });

  it("clamps the selection when the selected session disappears", async () => {
    const items = [entry({ title: "First" }), entry({ title: "Last old", archived: true })];
    const view = draw({ entries: items });
    await press(view.stdin, "a", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Last old");
    });
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("First");
    });
  });

  it("asks to open the selected session on Enter", async () => {
    const items = sessions(3);
    const view = draw({ entries: items });
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => {
      expect(view.onOpen).toHaveBeenCalledExactlyOnceWith(items[1]);
    });
  });

  it("does nothing on Enter when no row is shown", async () => {
    const view = draw({ entries: [] });
    await press(view.stdin, ENTER, "/");
    await vi.waitFor(() => {
      expect(view.frame()).toContain(SEARCH_KEYS);
    });
    expect(view.onOpen).not.toHaveBeenCalled();
  });

  it("asks to sync again on r", async () => {
    const view = draw();
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.onReload).toHaveBeenCalledOnce();
    });
  });

  it("does nothing on q: Jarbas quits only on Home, so the list stays as it was", async () => {
    const view = draw();
    const before = view.frame();
    // The `r` after the `q` is the positive marker: keys are handled in order, so its sync means the `q` was handled and did nothing.
    await press(view.stdin, "q", "r");
    await vi.waitFor(() => { expect(view.onReload).toHaveBeenCalledOnce(); });
    expect(view.frame()).toBe(before);
    expect(view.onHome).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
    expect(view.onOpenMenu).not.toHaveBeenCalled();
  });
});

describe("SessionList Escape", () => {
  it("asks for Home on Escape, in its legacy and its kitty form, when there is no search to clear", async () => {
    const view = draw();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.onHome).toHaveBeenCalledOnce(); });
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(view.onHome).toHaveBeenCalledTimes(2); });
  });

  it("clears a kept search first and asks for Home only on the next Escape", async () => {
    const view = draw({ entries: [entry({ title: "Fix it" }), entry({ title: "Other" })] });
    await press(view.stdin, "/", "i", "t", ENTER);
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("search: it"); });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.lines()[0]).not.toContain("search: it"); });
    expect(view.onHome).not.toHaveBeenCalled();
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.onHome).toHaveBeenCalledOnce(); });
  });

  it("takes Escape in search mode as cancelling the search, and does not ask for Home", async () => {
    const view = draw();
    await press(view.stdin, "/", "S", ESCAPE);
    await vi.waitFor(() => { expect(view.lines().at(-2)).not.toContain("/S"); });
    // `j` moving the selection is the marker that the Escape before it was handled as a list key.
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onHome).not.toHaveBeenCalled();
  });

  it("gives Escape to the open menu to close it, and does not ask for Home", async () => {
    const menu = { targets: openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" }), onPick: vi.fn(), onClose: vi.fn() };
    const view = draw({ menu, height: 14 });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(menu.onClose).toHaveBeenCalledOnce(); });
    expect(view.onHome).not.toHaveBeenCalled();
  });

  it("does not ask for Home while the shell has taken the keys: blocked, or busy", async () => {
    let taken = true;
    const view = draw({ blocked: () => taken });
    await press(view.stdin, ESCAPE);
    taken = false;
    // `j` moving the selection shows the list takes keys again, and that the Escape before it was ignored, not queued.
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onHome).not.toHaveBeenCalled();
    redraw(view, { active: false });
    await press(view.stdin, ESCAPE);
    redraw(view);
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).toContain("Session 03"); });
    expect(view.onHome).not.toHaveBeenCalled();
  });

  it("draws nothing and ignores every key while hidden, and shows the same list again, with the same state, when it is shown", async () => {
    const view = draw({ entries: sessions(6), height: 12 });
    await press(view.stdin, "/", "S", "e", ENTER, "a", "j", "j");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*3\/6/); });
    const before = view.frame();
    const hiddenProps = { entries: sessions(6), height: 12 };
    redraw(view, { ...hiddenProps, hidden: true });
    await vi.waitFor(() => { expect(view.frame().trim()).toBe(""); });
    await press(view.stdin, ESCAPE, "q", "r", ENTER, "j", "/");
    redraw(view, hiddenProps);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*3\/6/); });
    expect(view.lines().find((line) => line.startsWith("│ > "))).toBe(before.split("\n").find((line) => line.startsWith("│ > ")));
    // The list takes keys again, and none of the hidden ones was kept: `j` is a move (4/6), not text in a search that `/` would have opened.
    await pressUntil(view.stdin, "j", () => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*[45]\/6/); });
    expect(view.onHome).not.toHaveBeenCalled();
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
  });
});
