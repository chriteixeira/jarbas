import { describe, expect, it } from "vitest";
import { HINT_DROP_ORDER, fitHints, hintItems, hintText, inventoryHintItems } from "./hints.js";
import type { HintState } from "./hints.js";
import { cellWidth } from "./text.js";

const list: HintState = { active: true, menu: false, searching: false, query: "", showArchived: false, scoped: true };

describe("hintItems", () => {
  it("lists the list keys, with enter open and o open in first and q quit last", () => {
    expect(hintText(hintItems(list))).toBe(" enter open · o open in · / search · a archived · s global · i inventory · r sync · ↑↓ jk pgup pgdn g/G move · q quit");
  });

  it("says hide archived while archived sessions are shown", () => {
    expect(hintText(hintItems({ ...list, showArchived: true }))).toContain("a hide archived");
  });

  it("adds how to clear a kept search", () => {
    expect(hintText(hintItems({ ...list, query: "log" }))).toBe(
      " enter open · o open in · / search · esc clear · a archived · s global · i inventory · r sync · ↑↓ jk pgup pgdn g/G move · q quit",
    );
  });

  it("shows only what applies while searching, even with a query", () => {
    const text = " enter keep · esc clear · ↑↓ pgup pgdn move";
    expect(hintText(hintItems({ ...list, searching: true }))).toBe(text);
    expect(hintText(hintItems({ ...list, searching: true, query: "log" }))).toBe(text);
  });

  it("shows only the menu's own keys while the menu is open, and none of the list's", () => {
    const text = hintText(hintItems({ ...list, menu: true }));
    expect(text).toBe(" enter open · 1-9 pick · esc close · ↑↓ jk move");
    expect(text).not.toContain("quit");
    expect(text).not.toContain("search");
  });

  it("shows only Ctrl+C while the shell is busy, also with the menu open", () => {
    expect(hintText(hintItems({ ...list, active: false, searching: true }))).toBe(" ctrl+c quit");
    expect(hintText(hintItems({ ...list, active: false, menu: true }))).toBe(" ctrl+c quit");
  });

  it("only uses keys that have a drop rank", () => {
    const states: HintState[] = [list, { ...list, query: "x" }, { ...list, searching: true }, { ...list, active: false }, { ...list, menu: true }];
    for (const state of states) {
      for (const item of hintItems(state)) expect(HINT_DROP_ORDER).toContain(item.shortKeys ?? item.keys);
    }
  });

  it("drops r, then i, then s, then a, and only then the movement hint, then o", () => {
    const rank = (key: string): number => HINT_DROP_ORDER.indexOf(key);
    expect(rank("r")).toBeLessThan(rank("i"));
    expect(rank("i")).toBe(rank("r") + 1);
    expect(rank("i")).toBeLessThan(rank("s"));
    expect(rank("s")).toBeLessThan(rank("a"));
    expect(rank("a")).toBeLessThan(rank("↑↓ jk"));
    expect(rank("↑↓ jk")).toBeLessThan(rank("o"));
  });

  it("drops o open in after r and a but before search", () => {
    const rank = (key: string): number => HINT_DROP_ORDER.indexOf(key);
    expect(rank("o")).toBeGreaterThan(rank("r"));
    expect(rank("o")).toBeGreaterThan(rank("a"));
    expect(rank("o")).toBeLessThan(rank("/"));
  });

  it("uses each key once per mode, because the line is keyed by it", () => {
    for (const state of [list, { ...list, scoped: false }, { ...list, query: "x" }, { ...list, searching: true }, { ...list, menu: true }]) {
      const keys = hintItems(state).map((item) => item.keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe("inventoryHintItems", () => {
  it("lists i back, esc back, and q quit, as one fixed line", () => {
    expect(hintText(inventoryHintItems())).toBe(" i back · esc back · q quit");
  });

  it("uses each key once, because the line is keyed by it, and only keys that have a drop rank", () => {
    const keys = inventoryHintItems().map((item) => item.keys);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(HINT_DROP_ORDER).toContain(key);
  });

  it("fits whole from 27 columns, and drops i first, then esc, keeping q quit last", () => {
    expect(cellWidth(hintText(inventoryHintItems()))).toBe(27);
    expect(hintText(fitHints(inventoryHintItems(), 27))).toBe(" i back · esc back · q quit");
    expect(hintText(fitHints(inventoryHintItems(), 26))).toBe(" esc back · q quit");
    expect(hintText(fitHints(inventoryHintItems(), 17))).toBe(" q quit");
  });
});

describe("fitHints", () => {
  const WIDTHS = [0, 20, 40, 60, 79, 80, 100];
  const modes: Record<string, { state: HintState; expected: string[] }> = {
    list: {
      state: list,
      expected: [
        " ",
        " enter open · q quit",
        " enter open · / search · q quit",
        " enter open · o open in · / search · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a archived · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a archived · s global · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a archived · s global · i inventory · ↑↓ jk move · q quit",
      ],
    },
    "archived shown": {
      state: { ...list, showArchived: true },
      expected: [
        " ",
        " enter open · q quit",
        " enter open · / search · q quit",
        " enter open · o open in · / search · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a hide archived · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a hide archived · ↑↓ jk move · q quit",
        " enter open · o open in · / search · a hide archived · s global · i inventory · ↑↓ jk move · q quit",
      ],
    },
    "kept search": {
      state: { ...list, query: "log" },
      expected: [
        " ",
        " enter open · q quit",
        " enter open · / search · q quit",
        " enter open · o open in · / search · esc clear · q quit",
        " enter open · o open in · / search · esc clear · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc clear · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc clear · a archived · s global · ↑↓ jk move · q quit",
      ],
    },
    searching: {
      state: { ...list, searching: true },
      expected: [
        " ",
        " enter keep",
        " enter keep · esc clear · ↑↓ move",
        " enter keep · esc clear · ↑↓ pgup pgdn move",
        " enter keep · esc clear · ↑↓ pgup pgdn move",
        " enter keep · esc clear · ↑↓ pgup pgdn move",
        " enter keep · esc clear · ↑↓ pgup pgdn move",
      ],
    },
    "menu open": {
      state: { ...list, menu: true },
      expected: [
        " ",
        " enter open",
        " enter open · esc close · ↑↓ jk move",
        " enter open · 1-9 pick · esc close · ↑↓ jk move",
        " enter open · 1-9 pick · esc close · ↑↓ jk move",
        " enter open · 1-9 pick · esc close · ↑↓ jk move",
        " enter open · 1-9 pick · esc close · ↑↓ jk move",
      ],
    },
    busy: {
      state: { ...list, active: false },
      expected: [" ", " ctrl+c quit", " ctrl+c quit", " ctrl+c quit", " ctrl+c quit", " ctrl+c quit", " ctrl+c quit"],
    },
  };

  describe.each(Object.entries(modes))("in %s mode", (_name, { state, expected }) => {
    it.each(WIDTHS.map((width, index) => [width, expected[index]] as const))("at width %i", (width, line) => {
      expect(hintText(fitHints(hintItems(state), width))).toBe(line);
    });
  });

  it("uses the long movement form when the whole line fits, exactly 117 cells in the list", () => {
    const line = " enter open · o open in · / search · a archived · s global · i inventory · r sync · ↑↓ jk pgup pgdn g/G move · q quit";
    expect(cellWidth(line)).toBe(117);
    expect(hintText(fitHints(hintItems(list), 117))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 116))).toContain("↑↓ jk move");
  });

  it("keeps the short movement form while the short line fits: 103 cells in the list", () => {
    const line = " enter open · o open in · / search · a archived · s global · i inventory · r sync · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(103);
    expect(hintText(fitHints(hintItems(list), 103))).toBe(line);
  });

  it("drops r before i: at 94 columns the list line has i inventory and no r sync", () => {
    const line = " enter open · o open in · / search · a archived · s global · i inventory · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(94);
    expect(hintText(fitHints(hintItems(list), 94))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 102))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 93))).not.toContain("inventory");
  });

  it("drops r first and keeps the movement hint at 80 columns: the line is exactly 80 cells", () => {
    const line = " enter open · o open in · / search · a archived · s global · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(80);
    expect(hintText(fitHints(hintItems(list), 80))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 88))).toBe(line);
  });

  it("keeps the short movement hint down to 56 columns in the list, dropping r, then s, then a", () => {
    const shown = (width: number): string => hintText(fitHints(hintItems(list), width));
    expect(shown(80)).toBe(" enter open · o open in · / search · a archived · s global · ↑↓ jk move · q quit");
    expect(shown(70)).toBe(" enter open · o open in · / search · a archived · ↑↓ jk move · q quit");
    expect(shown(60)).toBe(" enter open · o open in · / search · ↑↓ jk move · q quit");
    expect(shown(56)).toBe(" enter open · o open in · / search · ↑↓ jk move · q quit");
    expect(shown(55)).toBe(" enter open · o open in · / search · q quit");
  });

  it("says scoped instead of global while the list shows the whole machine", () => {
    expect(hintText(hintItems({ ...list, scoped: false }))).toContain("a archived · s scoped · i inventory · r sync");
    expect(hintText(hintItems(list))).toContain("a archived · s global · i inventory · r sync");
  });

  it("has no s hint while searching, in the menu, or while busy, because s is text or off there", () => {
    for (const state of [{ ...list, searching: true }, { ...list, menu: true }, { ...list, active: false }]) {
      expect(hintItems(state).map((item) => item.keys)).not.toContain("s");
    }
  });

  it("falls back to the short form before dropping anything, then drops r, i, s, a, movement, and quit last", () => {
    const full = hintItems({ ...list, query: "log", showArchived: true });
    const seen: string[][] = [];
    for (let width = 140; width >= 0; width -= 1) {
      const keys = fitHints(full, width).map((item) => item.keys);
      if (JSON.stringify(seen.at(-1)) !== JSON.stringify(keys)) seen.push(keys);
    }
    expect(seen.map((keys) => keys.length)).toEqual([10, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(seen[0]).toContain("↑↓ jk pgup pgdn g/G");
    expect(seen[1]).toContain("↑↓ jk");
    expect(seen[2]).not.toContain("r");
    expect(seen[2]).toContain("i");
    expect(seen[3]).not.toContain("i");
    expect(seen[4]).not.toContain("s");
    expect(seen[5]).not.toContain("a");
    expect(seen[5]).toContain("↑↓ jk");
    expect(seen[6]).not.toContain("↑↓ jk");
    expect(seen[7]).not.toContain("o");
    expect(seen.at(-2)).toEqual(["q"]);
    expect(seen.at(-3)).toEqual(["enter", "q"]);
  });

  it("never exceeds the width (the empty line is the indent alone)", () => {
    for (const state of [list, { ...list, query: "log", showArchived: true }, { ...list, searching: true }, { ...list, menu: true }]) {
      for (let width = 0; width <= 100; width += 1) {
        expect(cellWidth(hintText(fitHints(hintItems(state), width)))).toBeLessThanOrEqual(Math.max(width, 1));
      }
    }
  });

  it("keeps the movement hint in the menu until `1-9` is gone, and in search mode as before", () => {
    expect(hintText(fitHints(hintItems({ ...list, menu: true }), 36))).toBe(" enter open · esc close · ↑↓ jk move");
    expect(hintText(fitHints(hintItems({ ...list, searching: true }), 33))).toBe(" enter keep · esc clear · ↑↓ move");
  });

  it("keeps the original order and returns nothing when nothing fits", () => {
    const full = hintItems({ ...list, query: "log", showArchived: true });
    expect(fitHints(full, 0)).toEqual([]);
    expect(fitHints(full, 30).map((item) => item.keys)).toEqual(["enter", "q"]);
  });
});
