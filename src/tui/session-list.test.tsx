import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import { ALT_Q, GLOBAL_SCOPE, ARROW_DOWN, ARROW_UP, BACKSPACE, CTRL_A, CTRL_R, ENTER, ESCAPE, KITTY, PAGE_DOWN, PAGE_UP, entry, layoutLines, press, pressUntil } from "../../test/tui-fixtures.js";
import { NO_SELECTION } from "./details-box.js";
import { screenLayout } from "./layout.js";
import { openTargets } from "./open-targets.js";
import type { OpenTarget } from "./open-targets.js";
import { SessionList } from "./session-list.js";
import { cellWidth } from "./text.js";

// The tests draw the whole machine unless they say otherwise, so the hint for `s` is "scoped".
const LIST_KEYS = " enter open · o open in · / search · a archived · s scoped · ↑↓ jk move · q quit";
const LIST_100 = " enter open · o open in · / search · a archived · s scoped · i inventory · ↑↓ jk move · q quit";
const LIST_103 = " enter open · o open in · / search · a archived · s scoped · i inventory · r sync · ↑↓ jk move · q quit";
const LIST_LONG = " enter open · o open in · / search · a archived · s scoped · i inventory · r sync · ↑↓ jk pgup pgdn g/G move · q quit";
const FILTER_KEYS = " enter open · o open in · / search · esc clear · ↑↓ jk move · q quit";
const SEARCH_KEYS = " enter keep · esc clear · ↑↓ pgup pgdn move";
const BUSY_KEYS = " ctrl+c quit";
import type { SessionListProps } from "./session-list.js";

afterEach(() => { cleanup(); });

const HOME = "/home/me";
const GLOBAL_VIEW = { folder: GLOBAL_SCOPE.folder, global: true };

/** A line without its side borders and their padding, trailing spaces trimmed. Lines without borders are only trimmed. */
function inside(line: string): string {
  return line.replace(/^│ /, "").replace(/ │$/, "").trimEnd();
}


/** `count` sessions titled "Session 01" and so on, in list order (same time, so ordered by catalog ID). */
function sessions(count: number): CatalogEntry[] {
  return Array.from({ length: count }, (_, index) => entry({ title: `Session ${String(index + 1).padStart(2, "0")}` }));
}

function draw(props: Partial<SessionListProps> = {}) {
  const callbacks = { onOpen: vi.fn(), onOpenMenu: vi.fn(), onOpenAndQuit: vi.fn(), onOpenNewTab: vi.fn(), onInventory: vi.fn(), onReload: vi.fn(), onQuit: vi.fn() };
  const view = render(<SessionList entries={sessions(3)} scope={GLOBAL_VIEW} height={10} width={80} home={HOME} timeZone="UTC" status="" active {...callbacks} {...props} />);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  /** The lines with the side borders and their padding taken off, and trailing spaces trimmed. */
  const content = (): string[] => lines().map(inside);
  const selected = (): string => content().find((line) => line.startsWith("> ")) ?? "";
  return { ...view, ...callbacks, frame, selected, lines, content };
}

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

  it("says so when there are no sessions at all", () => {
    expect(draw({ entries: [entry({ missing: true })] }).frame()).toContain("No sessions. Quit and run `mirante sync` to find them.");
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
      title: "TUI layout", projectPath: "/home/me/project/chriteixeira/mirante",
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
        boxed("  Date            Agent     Title                                    Folder", 80),
        boxed("─".repeat(76), 80),
        boxed("  24/11/26 14:30  Claude    Fix login                                shop", 80),
        boxed("  24/11/26 11:02  Codex     Docs cleanup                             site", 80),
        boxed("> 23/11/26 18:45  Claude    TUI layout                               mirante", 80),
        boxed("  23/11/26 09:10  Codex     Untitled                                 api", 80),
        ...blank,
        `╰${"─".repeat(78)}╯`,
        `╭─ Details ${"─".repeat(68)}╮`,
        boxed("Title    TUI layout", 80),
        boxed("Folder   ~/project/chriteixeira/mirante", 80),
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
      boxed("> 24/11/26 14:30  Claude    Fix login                                 shop", 80),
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

  it("shows Branch for Claude sessions only: the branch, detached for HEAD, a dash when none; never for Codex", async () => {
    const at = (updatedAt: string, gitBranch?: string) => ({ updatedAt, gitBranch });
    const view = draw({
      entries: [
        entry({ title: "One", native: at("2026-11-24T14:00:00.000Z", "feature/x") }),
        entry({ title: "Two", native: at("2026-11-24T13:00:00.000Z", "HEAD") }),
        entry({ title: "Three", native: at("2026-11-24T12:00:00.000Z") }),
        entry({ title: "Four", provider: "codex", native: at("2026-11-24T11:00:00.000Z", "main") }),
      ],
      height: 24, width: 80,
    });
    const last = (): string => inside(view.lines()[20] ?? "");
    await vi.waitFor(() => { expect(last()).toBe("Size     -                Agent   Claude         Branch  feature/x"); });
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(last()).toBe("Size     -                Agent   Claude         Branch  detached"); });
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(last()).toBe("Size     -                Agent   Claude         Branch  -"); });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(last()).toBe("Size     -                Agent   Codex");
      expect(view.frame()).not.toContain("Branch");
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

  it("makes provider text printable in the details", () => {
    const { frame } = draw({ entries: [entry({ title: "a\u001b[31mb", projectPath: "/work/x\u0007y" })], height: 24, width: 80 });
    expect(frame()).not.toContain("\u001b[31m");
    expect(frame()).toContain("Folder   /work/x�y");
  });
});

describe("SessionList small terminals", () => {
  const status = "the status";

  it.each([20, 30, 80])("lays out every height from 0 to 20 in exactly that many lines at width %i, none wider", (width) => {
    for (let height = 0; height <= 20; height += 1) {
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
      `> 17/11/26 10:00  Claude    Session 01${" ".repeat(34)}  app`,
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
      "> 24/11/26 14:30  Claude    Fix login                                 shop",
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

  it("shows the date of the last native activity in the given zone", () => {
    const { frame } = draw({ entries: [entry({ native: { updatedAt: "2026-11-24T02:30:00.000Z" } })], timeZone: "America/Sao_Paulo" });
    expect(frame()).toContain("23/11/26 23:30");
  });

  it("shows a blank date for an unparseable time and still draws the row", () => {
    const { lines } = draw({ entries: [entry({ title: "Odd", native: { updatedAt: "garbage" } })] });
    expect(inside(lines()[3] ?? "")).toBe(`> ${" ".repeat(14)}  Claude    Odd${" ".repeat(37)}  app`);
  });

  it("keeps the archived mark at the end of the title column, even when the title is cut", async () => {
    const view = draw({ entries: [entry({ title: "Old one", archived: true }), entry({ title: "x".repeat(100), archived: true })] });
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.content().find((line) => line.includes("Old one"))).toMatch(/Old one {23}\[archived\] {2}app$/);
      expect(view.content().find((line) => line.includes("xxx"))).toMatch(/x… \[archived\] {2}app$/);
    });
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
    const view = draw();
    await press(view.stdin, "a");
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(ARCHIVED_SHORT);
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

  const ARCHIVED_SHORT = " enter open · o open in · / search · a hide archived · ↑↓ jk move · q quit";
  const ARCHIVED_LONG = " enter open · o open in · / search · a hide archived · s scoped · i inventory · ↑↓ jk move · q quit";
  const FILTER_LONG = " enter open · o open in · / search · esc clear · a archived · s scoped · ↑↓ jk move · q quit";

  it.each([
    ["list", 80, [], LIST_KEYS],
    ["list", 100, [], LIST_100],
    ["list with archived shown", 80, ["a"], ARCHIVED_SHORT],
    ["list with archived shown", 100, ["a"], ARCHIVED_LONG],
    ["list with a kept search", 80, ["/", "l", ENTER], FILTER_KEYS],
    ["list with a kept search", 100, ["/", "l", ENTER], FILTER_LONG],
    ["search", 80, ["/"], SEARCH_KEYS],
    ["search", 100, ["/"], SEARCH_KEYS],
  ])("draw the %s hints at %i columns", async (_mode, width, keys, expected) => {
    const view = draw({ width });
    await press(view.stdin, ...keys);
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(expected);
    });
    expect(cellWidth(expected)).toBeLessThanOrEqual(width);
  });

  it("drop r before i, fall back to the short movement form below 117 columns, and keep the long one from 117", () => {
    expect(draw({ width: 102 }).lines().at(-1)).toBe(LIST_100);
    expect(draw({ width: 103 }).lines().at(-1)).toBe(LIST_103);
    expect(draw({ width: 116 }).lines().at(-1)).toBe(LIST_103);
    expect(draw({ width: 117 }).lines().at(-1)).toBe(LIST_LONG);
  });

  it("drop the least useful hints on a narrow terminal and never wrap", () => {
    const { lines } = draw({ width: 40 });
    expect(lines().at(-1)).toBe(" enter open · / search · q quit");
    for (const line of lines()) expect(cellWidth(line)).toBeLessThanOrEqual(40);
  });
});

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

  it("keeps the window full at the end of the list", async () => {
    const view = draw({ entries: sessions(10), height: 10 });
    await press(view.stdin, "G");
    await vi.waitFor(() => {
      expect(view.lines()[3]).toContain("Session 07");
      expect(view.lines()[6]).toContain("Session 10");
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

  it("matches the project folder name but not the rest of the path", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "q", "u", "a", "g");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("Jaguar kit");
    });
    await press(view.stdin, ESCAPE, "/", "w", "o", "r", "k", "/");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("No session matches the search.");
    });
  });

  it("drops control characters from typed text", async () => {
    const view = draw({ entries: named() });
    await press(view.stdin, "/", "d\u0007o");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/do_");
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
    await press(view.stdin, "o", "q");
    await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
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
    expect(view.onQuit).not.toHaveBeenCalled();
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

  it.each([20, 80])("lays out every height from 0 to 20 with the menu open in exactly that many lines at width %i, nothing overlapping", (width) => {
    const status = "the status";
    for (let height = 0; height <= 20; height += 1) {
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
    expect(view.lines()).toEqual(["> 1 Here, return to Mirante after", " enter open"].map((line, index) => (index === 1 ? MENU_KEYS : line)));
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
  const FOLDER = "/home/me/project/mirante";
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
    view.content().filter((line) => /work/.test(line) && /^[> ] /.test(line)).map((line) => /(\w+ work)/.exec(line)?.[1] ?? "");

  it("shows the folder with the home as ~ in the Sessions title, and the position within the scope", () => {
    const view = draw({ entries: scopeEntries(), scope: scoped });
    expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/2 ─╮$/);
    expect(titlesShown(view)).toEqual(["Root work", "Nested work"]);
  });

  it("does not show a sibling whose name starts like the folder, or the parent folder", () => {
    const view = draw({ entries: [...scopeEntries(), entry({ title: "Parent work", projectPath: "/home/me/project" })], scope: scoped });
    expect(view.frame()).not.toContain("Sibling work");
    expect(view.frame()).not.toContain("Parent work");
  });

  it("says all in the title and counts every session while global", () => {
    const view = draw({ entries: scopeEntries(), scope: { ...scoped, global: true } });
    expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 1\/5 ─╮$/);
  });

  it("hints s global while scoped and s scoped while global", async () => {
    const view = draw({ entries: scopeEntries(), scope: scoped, width: 100 });
    expect(view.lines().at(-1)).toContain("a archived · s global · i inventory");
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("a archived · s scoped · i inventory"); });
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
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/2 ─╮$/);
    });
  });

  it("started global, s goes to the scope folder and back", async () => {
    const view = draw({ entries: scopeEntries(), scope: { ...scoped, global: true } });
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/2 ─╮$/); });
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
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 1\/2 ─╮$/);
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
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/mirante ─+ 2\/2 ─╮$/);
      expect(view.selected()).toContain("Nested work");
    });
    // A third press, on its own, switches again, so the pair really cancelled.
    await press(view.stdin, "s");
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/^╭─ Sessions · all ─+ 3\/5 ─╮$/); });
  });

  it.each([
    ["scoped to global", { folder: FOLDER, global: false }, "Sibling work", /Sessions · all/],
    ["global to scoped", { folder: FOLDER, global: true }, "Nested work", /Sessions · ~\/project\/mirante/],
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
    expect(view.lines()[0]).toContain("~/project/mirante");
    expect(view.lines().at(-1)).toBe(SEARCH_KEYS);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: s {2}1\/1 ─╮$/); });
    expect(view.lines()[0]).toContain("~/project/mirante");
  });

  it("ignores s while the shell is busy and while the menu is open", async () => {
    const busy = draw({ entries: scopeEntries(), scope: scoped, active: false });
    await press(busy.stdin, "s");
    expect(busy.lines()[0]).toContain("~/project/mirante");
    const menu = draw({ entries: scopeEntries(), scope: scoped, height: 24, menu: { targets: openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" }), onPick: vi.fn(), onClose: vi.fn() } });
    await press(menu.stdin, "s");
    expect(menu.lines()[0]).toContain("~/project/mirante");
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

  it("neutralises control characters in the folder name", () => {
    const view = draw({ entries: [], scope: { folder: "/home/me/a\u001b[31mb\nc", global: false }, width: 80 });
    expect(view.lines()[0]).toBe(`╭─ Sessions · ~/a�[31mb�c ${"─".repeat(80 - 3 - "Sessions · ~/a�[31mb�c".length - 1 - 1 - 3 - 3)} 0/0 ─╮`);
    expect(view.frame()).not.toContain("\u001b");
  });

  it("cuts the folder from its start first on a narrow terminal, and keeps the counter", () => {
    const view = draw({ entries: [entry({ projectPath: "/home/me/project/mirante" })], scope: scoped, width: 30, height: 12 });
    expect(view.lines()[0]).toBe("╭─ Sessions · …irante ─ 1/1 ─╮");
    expect(cellWidth(view.lines()[0] ?? "")).toBe(30);
  });

  it("keeps the counter and drops the scope on a very narrow terminal, without overlap", () => {
    const view = draw({ entries: [entry({ projectPath: "/home/me/project/mirante" })], scope: scoped, width: 22, height: 12 });
    expect(view.lines()[0]).toBe("╭─ Sessions ─── 1/1 ─╮");
  });

  it("draws every line at the terminal width, whatever the scope", () => {
    for (const width of [20, 30, 40, 60, 80, 100]) {
      const view = draw({ entries: scopeEntries(), scope: scoped, width, height: 24 });
      for (const line of view.lines()) expect(cellWidth(line)).toBeLessThanOrEqual(width);
    }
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

  it.each([["Ctrl+A", CTRL_A], ["Alt+Q", ALT_Q], ["a paste of ii", "ii"], ["I", "I"]])("does not ask for the Inventory on %s", async (_name, key) => {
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
