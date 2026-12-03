import { describe, expect, it } from "vitest";
import { HINT_DROP_ORDER, fitHints, hintItems, hintText, homeHintItems, mcpHintItems, setupHintItems, skillsHintItems } from "./hints.js";
import type { HintState } from "./hints.js";
import { cellWidth } from "./text.js";

const list: HintState = { active: true, menu: false, searching: false, query: "", showArchived: false, scoped: true };

describe("hintItems", () => {
  it("lists the list keys, with enter open and o open in first and q quit last", () => {
    expect(hintText(hintItems(list))).toBe(" enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move · q quit");
  });

  it("says esc home while there is no kept search, and esc clear while there is one: never both, in the one place", () => {
    const keys = (state: HintState): string[] => hintItems(state).map((item) => `${item.keys} ${item.label}`);
    expect(keys(list)).toContain("esc home");
    expect(keys(list)).not.toContain("esc clear");
    expect(keys({ ...list, query: "log" })).toContain("esc clear");
    expect(keys({ ...list, query: "log" })).not.toContain("esc home");
    expect(keys(list).indexOf("esc home")).toBe(keys({ ...list, query: "log" }).indexOf("esc clear"));
  });

  it("has no i hint any more", () => {
    for (const state of [list, { ...list, query: "x" }, { ...list, scoped: false }]) expect(hintItems(state).map((item) => item.keys)).not.toContain("i");
    expect(HINT_DROP_ORDER).not.toContain("i");
  });

  it("says hide archived while archived sessions are shown", () => {
    expect(hintText(hintItems({ ...list, showArchived: true }))).toContain("a hide archived");
  });

  it("adds how to clear a kept search", () => {
    expect(hintText(hintItems({ ...list, query: "log" }))).toBe(
      " enter open · o open in · / search · esc clear · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move · q quit",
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

  it("drops r, then s, then a, and only then the movement hint, then o, then esc (home or clear), then / and enter", () => {
    const rank = (key: string): number => HINT_DROP_ORDER.indexOf(key);
    expect(rank("s")).toBe(rank("r") + 1);
    expect(rank("s")).toBeLessThan(rank("a"));
    expect(rank("o")).toBeLessThan(rank("esc"));
    expect(rank("esc")).toBeLessThan(rank("/"));
    expect(rank("esc")).toBeLessThan(rank("enter"));
    expect(rank("esc")).toBeLessThan(rank("q"));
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

describe("homeHintItems", () => {
  it("lists enter open, r sync, ? details, the movement hint, and q quit, with no digits (the area lines show their numbers)", () => {
    expect(hintText(homeHintItems(true))).toBe(" enter open · r sync · ? details · ↑↓ jk move · q quit");
  });

  it("shows only Ctrl+C while the shell is busy, as the list does", () => {
    expect(hintText(homeHintItems(false))).toBe(" ctrl+c quit");
  });

  it("uses each key once, because the line is keyed by it, and only keys that have a drop rank", () => {
    for (const items of [homeHintItems(true), homeHintItems(false), mcpHintItems(), skillsHintItems(true), skillsHintItems(false), setupHintItems(true, true), setupHintItems(true, false), setupHintItems(false, false)]) {
      const keys = items.map((item) => item.keys);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(HINT_DROP_ORDER).toContain(key);
    }
  });
});

describe("setupHintItems", () => {
  it("lists space toggle, ? details, enter save, move, and q quit, with esc back only from Home's Settings (the first start has nowhere to go back to)", () => {
    expect(hintText(setupHintItems(true, true))).toBe(" space toggle · ? details · enter save · ↑↓ jk move · q quit");
    expect(hintText(setupHintItems(true, false))).toBe(" space toggle · ? details · enter save · ↑↓ jk move · esc back · q quit");
    expect(hintText(setupHintItems(false, false))).toBe(" ctrl+c quit");
  });

  it("drops ? before esc, esc before space, and space before enter and q, and keeps the line whole at 80 columns", () => {
    const rank = (key: string): number => HINT_DROP_ORDER.indexOf(key);
    expect(rank("?")).toBeLessThan(rank("esc"));
    expect(rank("esc")).toBeLessThan(rank("space"));
    expect(rank("space")).toBeLessThan(rank("enter"));
    expect(rank("enter")).toBeLessThan(rank("q"));
    expect(rank("↑↓ jk")).toBeLessThan(rank("?"));
    expect(cellWidth(hintText(setupHintItems(true, false)))).toBeLessThanOrEqual(80);
  });
});

describe("mcpHintItems", () => {
  it("lists esc home and q quit, as one fixed line that fits whole from 18 columns, dropping esc before q", () => {
    expect(hintText(mcpHintItems())).toBe(" esc home · q quit");
    expect(cellWidth(hintText(mcpHintItems()))).toBe(18);
    expect(hintText(fitHints(mcpHintItems(), 18))).toBe(" esc home · q quit");
    expect(hintText(fitHints(mcpHintItems(), 17))).toBe(" q quit");
  });
});

describe("skillsHintItems", () => {
  it("lists move, ? details, esc home, and q quit while there is a skill to select, and only the way home and quit when there is none", () => {
    expect(hintText(skillsHintItems(true))).toBe(" ↑↓ jk move · ? details · esc home · q quit");
    expect(hintText(skillsHintItems(false))).toBe(" esc home · q quit");
    expect(cellWidth(hintText(skillsHintItems(true)))).toBeLessThanOrEqual(80);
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
        " enter open · o open in · / search · esc home · q quit",
        " enter open · o open in · / search · esc home · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc home · a archived · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk move · q quit",
      ],
    },
    "archived shown": {
      state: { ...list, showArchived: true },
      expected: [
        " ",
        " enter open · q quit",
        " enter open · / search · q quit",
        " enter open · o open in · / search · esc home · q quit",
        " enter open · o open in · / search · esc home · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc home · ↑↓ jk move · q quit",
        " enter open · o open in · / search · esc home · a hide archived · s global · ↑↓ jk move · q quit",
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

  it("uses the long movement form when the whole line fits, exactly 114 cells in the list", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move · q quit";
    expect(cellWidth(line)).toBe(114);
    expect(hintText(fitHints(hintItems(list), 114))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 113))).toContain("↑↓ jk move");
  });

  it("keeps the short movement form while the short line fits: 100 cells in the list", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(100);
    expect(hintText(fitHints(hintItems(list), 100))).toBe(line);
  });

  it("drops r before s: at 99 columns the list line has s global and no r sync", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(91);
    expect(hintText(fitHints(hintItems(list), 99))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 91))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 90))).not.toContain("s global");
  });

  it("drops r and s and keeps esc home and the movement hint at 80 columns: the line is exactly 80 cells", () => {
    const line = " enter open · o open in · / search · esc home · a archived · ↑↓ jk move · q quit";
    expect(cellWidth(line)).toBe(80);
    expect(hintText(fitHints(hintItems(list), 80))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 90))).toBe(line);
  });

  it("keeps the short movement hint down to 67 columns in the list, dropping r, then s, then a, then the movement hint, then o", () => {
    const shown = (width: number): string => hintText(fitHints(hintItems(list), width));
    expect(shown(80)).toBe(" enter open · o open in · / search · esc home · a archived · ↑↓ jk move · q quit");
    expect(shown(79)).toBe(" enter open · o open in · / search · esc home · ↑↓ jk move · q quit");
    expect(shown(67)).toBe(" enter open · o open in · / search · esc home · ↑↓ jk move · q quit");
    expect(shown(66)).toBe(" enter open · o open in · / search · esc home · q quit");
    expect(shown(54)).toBe(" enter open · o open in · / search · esc home · q quit");
    expect(shown(53)).toBe(" enter open · / search · esc home · q quit");
  });

  it("says scoped instead of global while the list shows the whole machine", () => {
    expect(hintText(hintItems({ ...list, scoped: false }))).toContain("a archived · s scoped · r sync");
    expect(hintText(hintItems(list))).toContain("a archived · s global · r sync");
  });

  it("has no s hint while searching, in the menu, or while busy, because s is text or off there", () => {
    for (const state of [{ ...list, searching: true }, { ...list, menu: true }, { ...list, active: false }]) {
      expect(hintItems(state).map((item) => item.keys)).not.toContain("s");
    }
  });

  it("falls back to the short form before dropping anything, then drops r, s, a, movement, o, and quit last", () => {
    const full = hintItems({ ...list, query: "log", showArchived: true });
    const seen: string[][] = [];
    for (let width = 140; width >= 0; width -= 1) {
      const keys = fitHints(full, width).map((item) => item.keys);
      if (JSON.stringify(seen.at(-1)) !== JSON.stringify(keys)) seen.push(keys);
    }
    expect(seen.map((keys) => keys.length)).toEqual([9, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(seen[0]).toContain("↑↓ jk pgup pgdn g/G");
    expect(seen[1]).toContain("↑↓ jk");
    expect(seen[2]).not.toContain("r");
    expect(seen[2]).toContain("s");
    expect(seen[3]).not.toContain("s");
    expect(seen[4]).not.toContain("a");
    expect(seen[4]).toContain("↑↓ jk");
    expect(seen[5]).not.toContain("↑↓ jk");
    expect(seen[6]).not.toContain("o");
    expect(seen[6]).toContain("esc");
    expect(seen[7]).not.toContain("esc");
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
