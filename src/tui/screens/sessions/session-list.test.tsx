import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import { BOUNDARY_HEIGHTS, ENTER, entry, press } from "../../../../test/tui-fixtures.js";
import { LIST_KEYS, LIST_NO_R, LIST_WITH_R, LIST_LONG, FILTER_KEYS, SEARCH_KEYS, BUSY_KEYS, inside, sessions, draw } from "../../../../test/session-list-fixtures.js";
import { NO_SELECTION } from "./details-box.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

describe("SessionList layout", () => {
  it("fills exactly the given height: Sessions box with header and rows, status line, key hints", () => {
    const { lines } = draw({ entries: sessions(2), height: 10 });
    expect(lines()).toHaveLength(10);
    expect(lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/2 ─╮$/);
    expect(lines()[1]).toContain("Date");
    expect(lines()[2]).toBe(`│ ${"─".repeat(76)} │`);
    expect(lines()[3]).toContain("Session 01");
    expect(lines()[7]).toMatch(/^╰─+╯$/);
    expect(lines()[9]).toBe(LIST_KEYS);
  });

  it("draws only the rows that fit", () => {
    const { frame } = draw({ entries: sessions(20), height: 10 });
    expect(frame()).toContain("Session 04");
    expect(frame()).not.toContain("Session 05");
  });

  it("keeps every row on one line, however long the title", () => {
    const { lines } = draw({ entries: [entry({ title: `Long ${"word ".repeat(60).trim()}`, projectPath: `/work/${"p".repeat(60)}` })], height: 7 });
    expect(lines()).toHaveLength(7);
    expect(lines()[3]).toContain("…");
    expect(lines()[3]).toHaveLength(80);
    expect(lines()[4]).not.toContain("word");
  });

  it("at height 1 keeps only the key hints, and at height 0 draws nothing", () => {
    expect(draw({ height: 1, status: "the status" }).lines()).toEqual([LIST_KEYS]);
    expect(draw({ height: 0, status: "the status" }).frame().trim()).toBe("");
  });

  it("shows the status line from the shell", () => {
    expect(draw({ status: "claude exited with code 0." }).frame()).toContain("claude exited with code 0.");
  });

  it("says so when there are no sessions at all, and to press r only while r syncs (the hints list it)", () => {
    const none = [entry({ missing: true })];
    expect(draw({ entries: none }).frame()).toContain("No sessions. Press r to sync.");
    for (const props of [{ refreshing: true }, { active: false }]) {
      const frame = draw({ entries: none, ...props }).frame();
      expect(frame, JSON.stringify(props)).toContain("No sessions.");
      expect(frame, JSON.stringify(props)).not.toContain("Press r");
    }
  });

  it("leaves enter open and o open in out of the hints while no row is shown", () => {
    const hints = draw({ entries: [entry({ missing: true })] }).lines().at(-1) ?? "";
    expect(hints).toContain("/ search");
    expect(hints).not.toContain("enter open");
    expect(hints).not.toContain("o open in");
  });

  it("points to the archived toggle when every session is archived", () => {
    expect(draw({ entries: [entry({ archived: true })] }).frame()).toContain("Press a to show archived ones.");
  });
});

/** The four sessions of the owner's sketch, newest first. */
function sketch(): CatalogEntry[] {
  return [
    entry({ title: "Fix login", projectPath: "/home/me/shop", native: { updatedAt: "2026-11-24T14:30:00.000Z", gitBranch: "main" } }),
    entry({ provider: "codex", title: "Docs cleanup", projectPath: "/home/me/site", native: { updatedAt: "2026-11-24T11:02:00.000Z" } }),
    entry({
      title: "TUI layout", projectPath: "/home/me/project/chriteixeira/jarbas",
      native: { createdAt: "2026-11-20T10:12:00.000Z", updatedAt: "2026-11-23T18:45:00.000Z", gitBranch: "main", sizeBytes: 1468006 },
    }),
    entry({ provider: "codex", projectPath: "/work/api", native: { updatedAt: "2026-11-23T09:10:00.000Z" } }),
  ];
}

const pad = (text: string, width: number): string => text + " ".repeat(width - cellWidth(text));
/** A box line: side borders, one space of padding each side, content padded to the inside width. */
const boxed = (text: string, width: number): string => `│ ${pad(text, width - 4)} │`;

describe("SessionList boxes", () => {
  it("draws the full 80x24 screen: Sessions box, Details box, status line, key hints", async () => {
    const view = draw({ entries: sketch(), height: 24, width: 80, status: "the status" });
    await press(view.stdin, "j", "j");
    const blank = Array.from({ length: 8 }, () => boxed("", 80));
    await vi.waitFor(() => {
      expect(view.lines()).toEqual([
        `╭─ Sessions · all ${"─".repeat(55)} 3/4 ─╮`,
        boxed("  Date            Agent     Title                                     Folder", 80),
        boxed("─".repeat(76), 80),
        boxed("  24/11/26 14:30  Claude    Fix login                                 shop", 80),
        boxed("  24/11/26 11:02  Codex     Docs cleanup                              site", 80),
        boxed("❯ 23/11/26 18:45  Claude    TUI layout                                jarbas", 80),
        boxed("  23/11/26 09:10  Codex     Untitled                                  api", 80),
        ...blank,
        `╰${"─".repeat(78)}╯`,
        `╭─ Details ${"─".repeat(68)}╮`,
        boxed("Title    TUI layout", 80),
        boxed("Folder   ~/project/chriteixeira/jarbas", 80),
        boxed("Created  20/11/26 10:12   Updated 23/11/26 18:45", 80),
        boxed("Size     1.4 MB           Agent   Claude         Branch  main", 80),
        `╰${"─".repeat(78)}╯`,
        "the status",
        LIST_KEYS,
      ]);
    });
  });

  it("fills a 100x30 terminal: 18 list rows and every line of a box 100 cells wide", () => {
    const { lines } = draw({ entries: sessions(40), height: 30, width: 100 });
    expect(lines()).toHaveLength(30);
    expect(lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/40 ─╮$/);
    expect(lines()[20]).toContain("Session 18");
    expect(lines()[21]).toMatch(/^╰─+╯$/);
    expect(lines()[22]).toMatch(/^╭─ Details ─+╮$/);
    expect(lines()[27]).toMatch(/^╰─+╯$/);
    for (const line of lines().slice(0, 28)) expect(cellWidth(line)).toBe(100);
  });

  it("keeps every line of a narrow terminal at its width", () => {
    const { lines } = draw({ entries: sketch(), height: 20, width: 20 });
    expect(lines()).toHaveLength(20);
    expect(lines()[0]).toBe("╭─ Sessions ─ 1/4 ─╮");
    for (const line of lines().slice(0, 18)) expect(cellWidth(line)).toBe(20);
    expect(lines().slice(12, 18)).toEqual([
      `╭─ Details ${"─".repeat(8)}╮`, boxed("Title    Fix lo…", 20), boxed("Folder   ~/shop", 20),
      boxed("Created  -", 20), boxed("Size     -", 20), `╰${"─".repeat(18)}╯`,
    ]);
  });

  it("drops the Details box on a short terminal and keeps the list", () => {
    const { lines, frame } = draw({ entries: sketch(), height: 8, width: 80, status: "the status" });
    expect(lines()).toEqual([
      `╭─ Sessions · all ${"─".repeat(55)} 1/4 ─╮`,
      boxed("  Date            Agent     Title                                     Folder", 80),
      boxed("─".repeat(76), 80),
      boxed("❯ 24/11/26 14:30  Claude    Fix login                                 shop", 80),
      boxed("  24/11/26 11:02  Codex     Docs cleanup                              site", 80),
      `╰${"─".repeat(78)}╯`,
      "the status",
      LIST_KEYS,
    ]);
    expect(frame()).not.toContain("Details");
  });

  it("shows the kept search and the archived toggle before the counter in the top border", async () => {
    const view = draw({ entries: [entry({ title: "Fix login" }), entry({ title: "Login page", archived: true }), entry({ title: "Docs" })] });
    await press(view.stdin, "a", "/", "l", "o", "g", ENTER);
    await vi.waitFor(() => {
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ search: log {2}archived shown {2}1\/2 ─╮$/);
    });
  });

  it("shows the search line in the status line's place while searching", async () => {
    const view = draw({ entries: sketch(), height: 24, width: 80, status: "the status" });
    await press(view.stdin, "/", "d", "o");
    await vi.waitFor(() => {
      expect(view.lines()[22]).toBe("/do_");
      expect(view.lines()[23]).toBe(SEARCH_KEYS);
    });
  });
});

describe("SessionList details", () => {
  it("follows the selection", async () => {
    const view = draw({ entries: sketch(), height: 24, width: 80 });
    expect(inside(view.lines()[17] ?? "")).toBe("Title    Fix login");
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(inside(view.lines()[17] ?? "")).toBe("Title    Docs cleanup");
      expect(inside(view.lines()[18] ?? "")).toBe("Folder   ~/site");
      expect(inside(view.lines()[20] ?? "")).toBe("Size     -                Agent   Codex");
    });
    await press(view.stdin, "G");
    await vi.waitFor(() => {
      expect(inside(view.lines()[17] ?? "")).toBe("Title    Untitled");
      expect(inside(view.lines()[18] ?? "")).toBe("Folder   /work/api");
    });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(inside(view.lines()[19] ?? "")).toBe("Created  20/11/26 10:12   Updated 23/11/26 18:45");
      expect(inside(view.lines()[20] ?? "")).toBe("Size     1.4 MB           Agent   Claude         Branch  main");
    });
  });

  it("searches the branch of a session, and the Folder column does not show it", async () => {
    const view = draw({ entries: sketch(), height: 24, width: 80 });
    await press(view.stdin, "/", "m", "a", "i", "n");
    await vi.waitFor(() => {
      expect(view.lines()[3]).toContain("Fix login");
      expect(view.lines()[4]).toContain("TUI layout");
      expect(view.lines()[3]).not.toContain("(main)");
      expect(view.lines()[5]).toBe(boxed("", 80));
    });
  });

  it("follows the search to the first match", async () => {
    const view = draw({ entries: sketch(), height: 24, width: 80 });
    await press(view.stdin, "/", "t", "u", "i");
    await vi.waitFor(() => {
      expect(inside(view.lines()[17] ?? "")).toBe("Title    TUI layout");
    });
  });

  it("shows one dim line and keeps its height when nothing is selected", () => {
    const { lines } = draw({ entries: [], height: 24, width: 80 });
    expect(lines()).toHaveLength(24);
    expect(lines().slice(16, 21).map(inside)).toEqual([`╭─ Details ${"─".repeat(68)}╮`, NO_SELECTION, "", "", ""]);
    expect(lines()[21]).toMatch(/^╰─+╯$/);
  });

});

describe("SessionList small terminals", () => {
  const status = "the status";

  // One width, the narrowest: a line that is too wide wraps there and breaks the line count too. Which parts each height shows is `layout.test.ts`; the wide width is drawn by the tests below.
  it("lays out the boundary heights from 0 to 20 in exactly that many lines at width 20, none wider", { timeout: 20_000 }, () => {
    const width = 20;
    for (const height of BOUNDARY_HEIGHTS) {
      const { lines, frame, unmount } = draw({ entries: sessions(30), height, width, status });
      if (height === 0) expect(frame().trim()).toBe("");
      else expect(lines()).toHaveLength(height);
      for (const line of lines()) expect(cellWidth(line)).toBeLessThanOrEqual(width);
      unmount();
    }
  });

  it("drops the Details box first, then the rule, then the header, then the borders, then the status line, then the last row", () => {
    const shown = (height: number) => {
      const { frame, lines, unmount } = draw({ entries: sessions(30), height, width: 80, status });
      const text = frame();
      const result = {
        details: text.includes("Details"), rule: lines().includes(`│ ${"─".repeat(76)} │`), header: text.includes("Date"), borders: text.includes("╭─ Sessions"),
        status: text.includes(status), row: text.includes("Session 01"), hints: lines().at(-1) === LIST_KEYS,
      };
      unmount();
      return result;
    };
    const all = { details: true, rule: true, header: true, borders: true, status: true, row: true, hints: true };
    const none = { details: false, rule: false, header: false };
    expect(shown(15)).toEqual(all);
    expect(shown(14)).toEqual({ ...all, details: false });
    expect(shown(7)).toEqual({ ...all, details: false });
    expect(shown(6)).toEqual({ ...all, details: false, rule: false });
    expect(shown(5)).toEqual({ ...all, ...none });
    expect(shown(4)).toEqual({ ...all, ...none, borders: false });
    expect(shown(3)).toEqual({ ...all, ...none, borders: false });
    expect(shown(2)).toEqual({ ...none, borders: false, status: false, row: true, hints: true });
    expect(shown(1)).toEqual({ ...none, borders: false, status: false, row: false, hints: true });
  });

  it("draws the rows full width without borders below 5 lines", () => {
    expect(draw({ entries: sessions(3), height: 4, status }).lines()).toEqual([
      `❯ 17/11/26 10:00  Claude    Session 01${" ".repeat(34)}  app`,
      `  17/11/26 10:00  Claude    Session 02${" ".repeat(34)}  app`,
      status,
      LIST_KEYS,
    ]);
  });
});

describe("SessionList columns", () => {
  const mixed = (): CatalogEntry[] => [
    entry({ title: "Fix login", projectPath: "/work/shop", native: { updatedAt: "2026-11-24T14:30:00.000Z", gitBranch: "main" } }),
    entry({ provider: "codex", title: "Docs", projectPath: "/work/site", native: { updatedAt: "2025-03-04T05:06:00.000Z" } }),
  ];

  it("lines up the header, the rule, and two rows: date, agent, title, folder", () => {
    const { lines, content } = draw({ entries: mixed() });
    expect(content().slice(1, 5)).toEqual([
      "  Date            Agent     Title                                     Folder",
      "─".repeat(76),
      "❯ 24/11/26 14:30  Claude    Fix login                                 shop",
      "  04/03/25 05:06  Codex     Docs                                      site",
    ]);
    const [header, , first, second] = lines().slice(1, 5) as [string, string, string, string];
    for (const [name, text] of [["Agent", "Claude"], ["Title", "Fix login"], ["Folder", "shop"]] as const) {
      expect(first.indexOf(text)).toBe(header.indexOf(name));
    }
    expect(second.indexOf("Codex")).toBe(header.indexOf("Agent"));
    expect(second.indexOf("site")).toBe(header.indexOf("Folder"));
  });

  it("keeps the columns in place when the title is long, and keeps every row one line of at most the width", () => {
    const { lines } = draw({ entries: [entry({ title: "t".repeat(200), projectPath: "/work/shop" }), entry({ title: "short", projectPath: "/work/shop" })] });
    const [header, , first, second] = lines().slice(1, 5) as [string, string, string, string];
    expect(first.indexOf("shop")).toBe(header.indexOf("Folder"));
    expect(second.indexOf("shop")).toBe(header.indexOf("Folder"));
    expect(first).toHaveLength(80);
    expect(first).toContain("…");
  });

  it("does not show the stored provider name", () => {
    expect(draw({ entries: mixed() }).frame()).not.toContain("claude-code");
  });
});

describe("key hints", () => {
  it("draw the list hints as the last line at 80 columns", () => {
    const { lines } = draw();
    expect(lines().at(-1)).toBe(LIST_KEYS);
    expect(cellWidth(LIST_KEYS)).toBeLessThanOrEqual(80);
  });

  it("show how to clear a kept search, and drop only what does not fit", async () => {
    const view = draw();
    await press(view.stdin, "/", "l", ENTER);
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(FILTER_KEYS);
    });
    expect(cellWidth(FILTER_KEYS)).toBeLessThanOrEqual(80);
  });

  it("say hide archived once archived sessions are shown", async () => {
    const view = draw({ width: 100 });
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toContain("a hide archived");
    });
  });

  it("show only the search keys while searching", async () => {
    const view = draw();
    await press(view.stdin, "/");
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(SEARCH_KEYS);
    });
  });

  it("show only Ctrl+C while the shell is busy", () => {
    expect(draw({ active: false }).lines().at(-1)).toBe(BUSY_KEYS);
  });

  const ARCHIVED_SHORT = " enter open · o open in · / search · esc home · a hide archived · ↑↓ jk move";

  it.each([
    ["list with archived shown", 80, ["a"], ARCHIVED_SHORT],
    ["list with a kept search", 80, ["/", "l", ENTER], FILTER_KEYS],
    ["search", 80, ["/"], SEARCH_KEYS],
  ])("draw the %s hints at %i columns", async (_mode, width, keys, expected) => {
    const view = draw({ width });
    await press(view.stdin, ...keys);
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(expected);
    });
    expect(cellWidth(expected)).toBeLessThanOrEqual(width);
  });

  it("drop r before s and s before the rest, fall back to the short movement form below 105 columns, and keep the long one from 105", () => {
    expect(draw({ width: 90 }).lines().at(-1)).toBe(LIST_NO_R);
    expect(draw({ width: 91 }).lines().at(-1)).toBe(LIST_WITH_R);
    expect(draw({ width: 104 }).lines().at(-1)).toBe(LIST_WITH_R);
    expect(draw({ width: 105 }).lines().at(-1)).toBe(LIST_LONG);
  });

  it("drop the least useful hints on a narrow terminal and never wrap", () => {
    const { lines } = draw({ width: 40 });
    expect(lines().at(-1)).toBe(" enter open · / search · esc home");
    for (const line of lines()) expect(cellWidth(line)).toBeLessThanOrEqual(40);
  });
});
