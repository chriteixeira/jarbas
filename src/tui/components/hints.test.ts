import { describe, expect, it } from "vitest";
import { HINT_DROP_ORDER, areaHintItems, fitHints, hintItems, hintText, homeHintItems, restoreHintItems, setupHintItems, confirmHintItems } from "./hints.js";
import type { HintState } from "./hints.js";
import { cellWidth } from "../../text.js";

const list: HintState = { active: true, menu: false, searching: false, query: "", showArchived: false, scoped: true, selectable: true };

describe("hintItems", () => {
  it("lists the list keys, with enter open and o open in first and no q quit (q quits only on Home)", () => {
    expect(hintText(hintItems(list))).toBe(" enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move");
  });

  it("says esc home while there is no kept search, and esc clear while there is one: never both, in the one place", () => {
    const keys = (state: HintState): string[] => hintItems(state).map((item) => `${item.keys} ${item.label}`);
    expect(keys(list)).toContain("esc home");
    expect(keys(list)).not.toContain("esc clear");
    expect(keys({ ...list, query: "log" })).toContain("esc clear");
    expect(keys({ ...list, query: "log" })).not.toContain("esc home");
    expect(keys(list).indexOf("esc home")).toBe(keys({ ...list, query: "log" }).indexOf("esc clear"));
  });

  it("leaves r sync out while a refresh runs, and only it: every other key still works", () => {
    expect(hintText(hintItems({ ...list, refreshing: true }))).toBe(" enter open · o open in · / search · esc home · a archived · s global · ↑↓ jk pgup pgdn g/G move");
    expect(hintText(hintItems({ ...list, refreshing: false }))).toBe(hintText(hintItems(list)));
    expect(hintText(hintItems({ ...list, refreshing: true, active: false }))).toBe(" ctrl+c quit");
  });

  it("leaves enter open and o open in out while no row can be selected (an empty list), and only them", () => {
    expect(hintText(hintItems({ ...list, selectable: false }))).toBe(" / search · esc home · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move");
  });

  it("says hide archived while archived sessions are shown", () => {
    expect(hintText(hintItems({ ...list, showArchived: true }))).toContain("a hide archived");
  });

  it("has no q quit hint in any list mode: q quits only on Home", () => {
    for (const state of [list, { ...list, scoped: false }, { ...list, query: "x" }, { ...list, showArchived: true }, { ...list, searching: true }, { ...list, menu: true }]) {
      expect(hintItems(state).map((item) => item.keys)).not.toContain("q");
    }
  });

  it("adds how to clear a kept search", () => {
    expect(hintText(hintItems({ ...list, query: "log" }))).toBe(
      " enter open · o open in · / search · esc clear · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move",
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

  it("shows only Escape to cancel while the shell is busy with work Escape cancels, and the cancel means nothing while the shell is free", () => {
    expect(hintText(hintItems({ ...list, active: false, cancel: true }))).toBe(" esc cancel");
    expect(hintText(hintItems({ ...list, active: false, cancel: true, refreshing: true }))).toBe(" esc cancel");
    expect(hintItems({ ...list, cancel: true })).toEqual(hintItems(list));
  });

  it("only uses keys that have a drop rank", () => {
    const states: HintState[] = [list, { ...list, query: "x" }, { ...list, searching: true }, { ...list, active: false }, { ...list, active: false, cancel: true }, { ...list, menu: true }];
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
    expect(hintText(homeHintItems(false, true))).toBe(" ctrl+c quit");
  });

  it("leaves r sync out while a refresh runs, as the list does", () => {
    expect(hintText(homeHintItems(true, true))).toBe(" enter open · ? details · ↑↓ jk move · q quit");
  });

  it("uses each key once, because the line is keyed by it, and only keys that have a drop rank", () => {
    for (const items of [homeHintItems(true), homeHintItems(true, true), homeHintItems(false), areaHintItems(true), areaHintItems(false), setupHintItems(true, true), setupHintItems(true, false), setupHintItems(true, false, true), setupHintItems(false, false), confirmHintItems(true), confirmHintItems(false)]) {
      const keys = items.map((item) => item.keys);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(HINT_DROP_ORDER).toContain(key);
    }
  });
});

describe("setupHintItems", () => {
  it("lists space toggle, ? details, enter save, and move, then q quit on the first start only (nowhere to go back to) and esc back from Home's Settings only (q does nothing there)", () => {
    expect(hintText(setupHintItems(true, true))).toBe(" space toggle · ? details · enter save · ↑↓ jk move · q quit");
    expect(hintText(setupHintItems(true, false))).toBe(" space toggle · ? details · enter save · ↑↓ jk move · esc back");
    expect(hintText(setupHintItems(false, false))).toBe(" ctrl+c quit");
  });

  it("lists, on Settings' row that opens the Restore page, only the keys that work there: enter open, ? details, move, and esc back (no space, no save)", () => {
    expect(hintText(setupHintItems(true, false, true))).toBe(" enter open · ? details · ↑↓ jk move · esc back");
    expect(hintText(setupHintItems(false, false, true))).toBe(" ctrl+c quit");
    expect(hintText(fitHints(setupHintItems(true, false, true), 30))).toBe(" enter open · esc back"); // The moves go first, then `?`: the way in and the way back stay.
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

describe("confirmHintItems", () => {
  it("lists ←→ choose, enter confirm, and esc home (or the word a question gives Escape), with no q quit (q does nothing there) and no y or n (the options show their own words)", () => {
    expect(hintText(confirmHintItems(true))).toBe(" ←→ choose · enter confirm · esc home");
    expect(hintText(confirmHintItems(true, "cancel"))).toBe(" ←→ choose · enter confirm · esc cancel");
  });

  it("shows only Ctrl+C while the shell is busy", () => {
    expect(hintText(confirmHintItems(false))).toBe(" ctrl+c quit");
  });

  it("keeps the line whole at 80 columns, and at a narrow width drops ←→ first, then esc, then enter", () => {
    expect(cellWidth(hintText(confirmHintItems(true)))).toBeLessThanOrEqual(80);
    expect(hintText(fitHints(confirmHintItems(true), 30))).toBe(" enter confirm · esc home");
    expect(hintText(fitHints(confirmHintItems(true), 20))).toBe(" enter confirm");
    expect(fitHints(confirmHintItems(true), 8)).toEqual([]);
  });
});

describe("areaHintItems", () => {
  it("lists move, ? details, and esc home while there is a row to select, and only the way home when there is none, with no q quit (q does nothing in an area)", () => {
    expect(hintText(areaHintItems(true))).toBe(" ↑↓ jk move · ? details · esc home");
    expect(hintText(areaHintItems(false))).toBe(" esc home");
    expect(cellWidth(hintText(areaHintItems(true)))).toBeLessThanOrEqual(80);
    expect(hintText(fitHints(areaHintItems(false), 9))).toBe(" esc home");
    expect(fitHints(areaHintItems(false), 8)).toEqual([]);
  });
});

describe("fitHints", () => {
  const WIDTHS = [0, 20, 40, 60, 79, 80, 100];
  const modes: Record<string, { state: HintState; expected: string[] }> = {
    list: {
      state: list,
      expected: [
        " ",
        " enter open",
        " enter open · / search · esc home",
        " enter open · o open in · / search · esc home · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a archived · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a archived · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk move",
      ],
    },
    "archived shown": {
      state: { ...list, showArchived: true },
      expected: [
        " ",
        " enter open",
        " enter open · / search · esc home",
        " enter open · o open in · / search · esc home · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a hide archived · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a hide archived · ↑↓ jk move",
        " enter open · o open in · / search · esc home · a hide archived · s global · r sync · ↑↓ jk move",
      ],
    },
    "kept search": {
      state: { ...list, query: "log" },
      expected: [
        " ",
        " enter open",
        " enter open · / search · esc clear",
        " enter open · o open in · / search · esc clear · ↑↓ jk move",
        " enter open · o open in · / search · esc clear · a archived · ↑↓ jk move",
        " enter open · o open in · / search · esc clear · a archived · ↑↓ jk move",
        " enter open · o open in · / search · esc clear · a archived · s global · r sync · ↑↓ jk move",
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

  it("uses the long movement form when the whole line fits, exactly 105 cells in the list", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk pgup pgdn g/G move";
    expect(cellWidth(line)).toBe(105);
    expect(hintText(fitHints(hintItems(list), 105))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 104))).toContain("↑↓ jk move");
  });

  it("keeps the short movement form while the short line fits: 91 cells in the list", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · r sync · ↑↓ jk move";
    expect(cellWidth(line)).toBe(91);
    expect(hintText(fitHints(hintItems(list), 91))).toBe(line);
  });

  it("drops r before s: at 90 columns the list line has s global and no r sync", () => {
    const line = " enter open · o open in · / search · esc home · a archived · s global · ↑↓ jk move";
    expect(cellWidth(line)).toBe(82);
    expect(hintText(fitHints(hintItems(list), 90))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 82))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 81))).not.toContain("s global");
  });

  it("drops r and s and keeps esc home and the movement hint at 80 columns: the line is 71 cells, and s global would make it 82", () => {
    const line = " enter open · o open in · / search · esc home · a archived · ↑↓ jk move";
    expect(cellWidth(line)).toBe(71);
    expect(hintText(fitHints(hintItems(list), 71))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 80))).toBe(line);
    expect(hintText(fitHints(hintItems(list), 81))).toBe(line);
  });

  it("keeps the short movement hint down to 58 columns in the list, dropping r, then s, then a, then the movement hint, then o", () => {
    const shown = (width: number): string => hintText(fitHints(hintItems(list), width));
    expect(shown(71)).toBe(" enter open · o open in · / search · esc home · a archived · ↑↓ jk move");
    expect(shown(70)).toBe(" enter open · o open in · / search · esc home · ↑↓ jk move");
    expect(shown(58)).toBe(" enter open · o open in · / search · esc home · ↑↓ jk move");
    expect(shown(57)).toBe(" enter open · o open in · / search · esc home");
    expect(shown(45)).toBe(" enter open · o open in · / search · esc home");
    expect(shown(44)).toBe(" enter open · / search · esc home");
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

  it("falls back to the short form before dropping anything, then drops r, s, a, movement, o, esc, search, and enter last", () => {
    const full = hintItems({ ...list, query: "log", showArchived: true });
    const seen: string[][] = [];
    for (let width = 140; width >= 0; width -= 1) {
      const keys = fitHints(full, width).map((item) => item.keys);
      if (JSON.stringify(seen.at(-1)) !== JSON.stringify(keys)) seen.push(keys);
    }
    expect(seen.map((keys) => keys.length)).toEqual([8, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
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
    expect(seen.at(-2)).toEqual(["enter"]);
    expect(seen.at(-3)).toEqual(["enter", "/"]);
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
    expect(fitHints(full, 30).map((item) => item.keys)).toEqual(["enter", "/"]);
  });
});

describe("restoreHintItems", () => {
  it("lists Enter and Escape back in a field, with what Enter does there, and Tab where it completes a folder", () => {
    expect(hintText(restoreHintItems(true, { kind: "input", enter: "next" }))).toBe(" enter next · esc back");
    expect(hintText(restoreHintItems(true, { kind: "input", enter: "use folder", complete: "complete" }))).toBe(" enter use folder · tab complete · esc back");
  });

  it("lists Enter, back, and move on the lines of the folder dialog", () => {
    expect(hintText(restoreHintItems(true, { kind: "choices", enter: "choose" }))).toBe(" enter choose · esc back · ↑↓ jk move");
  });

  it("lists check, another folder, back, and move on a project, restore, back, and move on the Restore button, and only back when the backup has no project to restore", () => {
    expect(hintText(restoreHintItems(true, { kind: "projects", selectable: true, button: false }))).toBe(" space check · e folder · esc back · ↑↓ jk move");
    expect(hintText(restoreHintItems(true, { kind: "projects", selectable: true, button: false, find: "find folders" }))).toBe(" space check · e folder · f find folders · esc back · ↑↓ jk move");
    expect(hintText(restoreHintItems(true, { kind: "projects", selectable: true, button: true }))).toBe(" enter restore · esc back · ↑↓ jk move");
    expect(hintText(restoreHintItems(true, { kind: "projects", selectable: false, button: false }))).toBe(" esc back");
  });

  it("lists back on the result, and scroll only when the result is taller than its window", () => {
    expect(hintText(restoreHintItems(true, { kind: "result", scroll: false }))).toBe(" esc back");
    expect(hintText(restoreHintItems(true, { kind: "result", scroll: true }))).toBe(" esc back · ↑↓ jk scroll");
  });

  it("lists only Escape to cancel while a pass runs, on every step", () => {
    for (const state of [{ kind: "input", enter: "read" }, { kind: "choices", enter: "choose" }, { kind: "projects", selectable: true, button: false }, { kind: "projects", selectable: true, button: true }, { kind: "result", scroll: true }] as const) {
      expect(hintText(restoreHintItems(false, state))).toBe(" esc cancel");
    }
  });

  it("uses each key once and only keys that have a drop rank, drops f, tab, and e before esc and esc before space and enter, and fits the list's line at 80 columns", () => {
    const states = [
      { kind: "input", enter: "next" }, { kind: "input", enter: "use folder", complete: "complete" }, { kind: "choices", enter: "choose" },
      { kind: "projects", selectable: true, button: false }, { kind: "projects", selectable: true, button: false, find: "find folders" },
      { kind: "projects", selectable: true, button: true }, { kind: "projects", selectable: false, button: false }, { kind: "result", scroll: true },
    ] as const;
    for (const state of states) {
      const keys = restoreHintItems(true, state).map((item) => item.keys);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(HINT_DROP_ORDER).toContain(key);
    }
    const rank = (key: string): number => HINT_DROP_ORDER.indexOf(key);
    expect(rank("f")).toBeLessThan(rank("e"));
    expect(rank("tab")).toBeLessThan(rank("esc"));
    expect(rank("e")).toBeLessThan(rank("esc"));
    expect(rank("esc")).toBeLessThan(rank("space"));
    expect(rank("space")).toBeLessThan(rank("enter"));
    const listItems = restoreHintItems(true, { kind: "projects", selectable: true, button: false });
    expect(fitHints(listItems, 80)).toEqual(listItems);
    expect(hintText(fitHints(listItems, 40))).toBe(" space check · e folder · esc back");
    expect(hintText(fitHints(listItems, 30))).toBe(" space check · esc back");
    const buttonItems = restoreHintItems(true, { kind: "projects", selectable: true, button: true });
    expect(fitHints(buttonItems, 80)).toEqual(buttonItems);
    expect(hintText(fitHints(buttonItems, 25))).toBe(" enter restore · esc back");
    const findItems = restoreHintItems(true, { kind: "projects", selectable: true, button: false, find: "find folders" });
    expect(hintText(fitHints(findItems, 80))).toBe(" space check · e folder · f find folders · esc back · ↑↓ jk move");
    expect(hintText(fitHints(findItems, 52))).toBe(" space check · e folder · f find folders · esc back");
    expect(hintText(fitHints(findItems, 40))).toBe(" space check · e folder · esc back");
  });
});
