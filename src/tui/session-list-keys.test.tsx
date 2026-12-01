import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { ALT_Q, ARROW_DOWN, ARROW_UP, BACKSPACE, CTRL_A, CTRL_R, ENTER, ESCAPE, PAGE_DOWN, PAGE_UP, entry, press, pressUntil } from "../../test/tui-fixtures.js";
import { LIST_KEYS, FILTER_KEYS, SEARCH_KEYS, BUSY_KEYS, HOME, GLOBAL_VIEW, sessions, draw } from "../../test/session-list-fixtures.js";
import { openTargets } from "./open-targets.js";
import { SessionList } from "./session-list.js";
import type { SessionListProps } from "./session-list.js";

afterEach(() => { cleanup(); });

describe("SessionList navigation", () => {
  it("starts on the first row", () => {
    expect(draw().selected()).toContain("Session 01");
  });

  it("moves the selection down with the down arrow and with j", async () => {
    const view = draw();
    await press(view.stdin, ARROW_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 03");
      expect(view.frame()).toContain("3/3 ─╮");
    });
  });

  it("moves the selection up with the up arrow and with k", async () => {
    const view = draw();
    await press(view.stdin, "G", ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("keeps the selection on the last row when down is pressed there, and on the first when up is pressed there", async () => {
    const view = draw();
    await press(view.stdin, "j", "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 03");
    });
    await press(view.stdin, "g", "k", ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("jumps to the last row with G and to the first with g", async () => {
    const view = draw({ entries: sessions(20) });
    await press(view.stdin, "G");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 20");
      expect(view.frame()).toContain("20/20 ─╮");
    });
    await press(view.stdin, "g");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("moves a page at a time with PageDown and PageUp, stopping at the ends", async () => {
    const view = draw({ entries: sessions(12), height: 10 });
    await press(view.stdin, PAGE_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 05");
    });
    await press(view.stdin, PAGE_DOWN, PAGE_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 12");
    });
    await press(view.stdin, PAGE_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 08");
    });
    await press(view.stdin, PAGE_UP, PAGE_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("scrolls the window only when the selection leaves it", async () => {
    const view = draw({ entries: sessions(10), height: 10 });
    await press(view.stdin, "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 04");
      expect(view.lines()[3]).toContain("Session 01");
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.lines()[3]).toContain("Session 02");
      expect(view.selected()).toContain("Session 05");
    });
    await press(view.stdin, "k", "k", "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
      expect(view.lines()[3]).toContain("Session 02");
    });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
      expect(view.lines()[3]).toContain("Session 01");
    });
  });

  it("reacts to a new height and keeps the selection in view", async () => {
    const items = sessions(10);
    const view = draw({ entries: items, height: 10 });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
    await press(view.stdin, "j", "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 05");
    });
    view.rerender(<SessionList entries={items} scope={GLOBAL_VIEW} height={8} width={80} home={HOME} timeZone="UTC" status="" active onOpen={vi.fn()} onOpenMenu={vi.fn()} onOpenAndQuit={vi.fn()} onOpenNewTab={vi.fn()} onInventory={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} />);
    await vi.waitFor(() => {
      expect(view.lines()).toHaveLength(8);
      expect(view.lines()[3]).toContain("Session 04");
      expect(view.lines()[4]).toMatch(/^│ > .*Session 05/);
    });
  });

  it("ignores Ctrl and Alt combinations in the list: Ctrl+R, Ctrl+A, Alt+q", async () => {
    const view = draw();
    await press(view.stdin, CTRL_R, CTRL_A, ALT_Q, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it("ignores keys that arrive as one multi-character string, such as a paste", async () => {
    const view = draw({ entries: sessions(5) });
    await press(view.stdin, "jj", "qq", "rr", "aa", "G\r", "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it("ignores keys while inactive", async () => {
    const items = sessions(3);
    const view = draw({ entries: items, active: false });
    await press(view.stdin, "j", "q", ENTER);
    expect(view.frame()).toContain(BUSY_KEYS);
    // Active again, one j moves from the first row to the second only if the earlier j was ignored.
    view.rerender(<SessionList entries={items} scope={GLOBAL_VIEW} height={10} width={80} home={HOME} timeZone="UTC" status="" active onOpen={view.onOpen} onOpenMenu={view.onOpenMenu} onOpenAndQuit={view.onOpenAndQuit} onOpenNewTab={view.onOpenNewTab} onInventory={view.onInventory} onReload={view.onReload} onQuit={view.onQuit} />);
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
  });
});

describe("SessionList search", () => {
  const named = (): CatalogEntry[] => [
    entry({ title: "Fix login" }), entry({ title: "Write docs" }), entry({ title: "Login page" }), entry({ title: "Jaguar kit", projectPath: "/work/quagga" }),
  ];

  it("filters rows while typing after /", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "l", "o", "g");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/log_");
      expect(view.frame()).toContain("Fix login");
      expect(view.frame()).toContain("Login page");
      expect(view.frame()).not.toContain("Write docs");
      expect(view.frame()).toContain("1/2 ─╮");
    });
  });

  it("treats j, k, q, a, g, G, r, and / as text while searching", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "j", "k", "q", "a", "g", "G", "r", "/");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/jkqagGr/_");
      expect(view.onQuit).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.frame()).not.toContain("archived shown");
    });
  });

  it("takes a key that arrives in the same tick as / as text, and one that arrives in the same tick as Enter as a list key", async () => {
    const view = draw({ entries: named() });
    // One ordered write each: the list has not drawn the search mode (or the end of it) when the next key comes.
    for (const key of ["/", "a", "q"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain("/aq_"); });
    expect(view.frame()).not.toContain("archived shown");
    expect(view.onQuit).not.toHaveBeenCalled();
    for (const key of [ENTER, "a"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain("archived shown"); });
    expect(view.frame()).toContain("search: aq");
  });

  it("still moves with the arrows while searching", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "l", "o", "g", "i", "n", ARROW_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Login page");
    });
    await press(view.stdin, ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Fix login");
    });
  });

  it("edits the search with Backspace", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "d", "o", "x", BACKSPACE);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/do_");
      expect(view.frame()).toContain("Write docs");
    });
  });

  it("leaves search on Enter, keeps the filter, and gives the letter keys back", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "l", "o", "g", ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("search: log");
      expect(view.frame()).not.toContain("Write docs");
      expect(view.onOpen).not.toHaveBeenCalled();
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Login page");
    });
    await press(view.stdin, "q");
    await vi.waitFor(() => {
      expect(view.onQuit).toHaveBeenCalledOnce();
    });
  });

  it("clears the search on Escape", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "d", "o", "c", ESCAPE);
    await vi.waitFor(() => {
      expect(view.frame()).not.toContain("/doc");
      expect(view.frame()).toContain("Fix login");
      expect(view.frame()).toContain("1/4 ─╮");
      expect(view.frame()).toContain(LIST_KEYS);
    });
  });

  it("clears a kept filter with Escape outside search mode", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "d", "o", "c", ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain(FILTER_KEYS);
    });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("1/4 ─╮");
    });
  });

  it("puts the selection back on the first row when the search text changes", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "G", "/", "i");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Fix login");
    });
  });

  it.each([["claude", "Alpha"], ["Codex", "Beta"]])(
    "finds sessions by the stored provider name, which the agent label is part of: %s",
    async (query, expected) => {
      const view = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta", provider: "codex" })] });
      await press(view.stdin, "/", ...query);
      await vi.waitFor(() => {
        expect(view.frame()).toContain(`/${query}_`);
        expect(view.frame()).toContain(expected);
        expect(view.frame()).not.toContain(expected === "Alpha" ? "Beta" : "Alpha");
      });
    },
  );

  it("shows the keys that work in search mode", async () => {
    const view = draw();
    await press(view.stdin, "/");
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(SEARCH_KEYS);
      expect(view.frame()).not.toContain("q quit");
    });
  });
});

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

  it("asks to sync again on r and to quit on q", async () => {
    const view = draw();
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.onReload).toHaveBeenCalledOnce();
    });
    await press(view.stdin, "q");
    await vi.waitFor(() => {
      expect(view.onQuit).toHaveBeenCalledOnce();
    });
  });
});

describe("SessionList inventory key", () => {
  /** The list as `draw` makes it, drawn again with `props`: the marker step of the tests below. */
  function active(view: ReturnType<typeof draw>, props: Partial<SessionListProps> = {}) {
    view.rerender(<SessionList entries={sessions(3)} scope={GLOBAL_VIEW} height={10} width={80} home={HOME} timeZone="UTC" status="" active onOpen={view.onOpen} onOpenMenu={view.onOpenMenu} onOpenAndQuit={view.onOpenAndQuit} onOpenNewTab={view.onOpenNewTab} onInventory={view.onInventory} onReload={view.onReload} onQuit={view.onQuit} {...props} />);
  }

  it("asks for the Inventory on i", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.onInventory).toHaveBeenCalledOnce(); });
  });

  it("takes i as text while searching, and does not ask for the Inventory", async () => {
    const view = draw({ entries: [entry({ title: "Fix it" }), entry({ title: "Other" })] });
    await press(view.stdin, "/", "i", "t");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/it_"); });
    expect(view.onInventory).not.toHaveBeenCalled();
  });

  it.each([["a paste of ii", "ii"], ["I", "I"]])("does not ask for the Inventory on %s", async (_name, key) => {
    const view = draw();
    await press(view.stdin, key, "j");
    // `j` moving the selection is the marker that the key before it was handled.
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onInventory).not.toHaveBeenCalled();
  });

  it("ignores i while the menu is open", async () => {
    const menu = { targets: openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" }), onPick: vi.fn(), onClose: vi.fn() };
    const view = draw({ menu, height: 14 });
    await press(view.stdin, "i");
    // Without the menu the list takes keys again: `j` moving the selection shows the earlier `i` was ignored, not queued.
    active(view, { height: 14 });
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).not.toContain("Session 01"); });
    expect(view.onInventory).not.toHaveBeenCalled();
  });

  it("ignores i while the shell is busy", async () => {
    const view = draw({ active: false });
    await press(view.stdin, "i");
    active(view);
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).not.toContain("Session 01"); });
    expect(view.onInventory).not.toHaveBeenCalled();
  });

  it("draws nothing and ignores every key while hidden, and shows the same list again, with the same state, when it is shown", async () => {
    const view = draw({ entries: sessions(6), height: 12 });
    await press(view.stdin, "/", "S", "e", ENTER, "a", "j", "j");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*3\/6/); });
    const before = view.frame();
    const hiddenProps = { entries: sessions(6), height: 12 };
    active(view, { ...hiddenProps, hidden: true });
    await vi.waitFor(() => { expect(view.frame().trim()).toBe(""); });
    await press(view.stdin, "i", "q", "r", ENTER, "j", "/");
    active(view, hiddenProps);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*3\/6/); });
    expect(view.lines().find((line) => line.startsWith("│ > "))).toBe(before.split("\n").find((line) => line.startsWith("│ > ")));
    // The list takes keys again, and none of the hidden ones was kept: `j` is a move (4/6), not text in a search that `/` would have opened.
    await pressUntil(view.stdin, "j", () => { expect(view.lines()[0]).toMatch(/search: Se.*archived shown.*[45]\/6/); });
    expect(view.onInventory).not.toHaveBeenCalled();
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
  });
});
