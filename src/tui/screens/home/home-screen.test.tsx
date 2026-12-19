import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, KITTY, press } from "../../../../test/tui-fixtures.js";
import { draw } from "../../../../test/home-screen-fixtures.js";
import { artLineWidth } from "../../components/terminal-art.js";
import { cellWidth } from "../../../text.js";
import { SPINNER_FRAMES } from "../../hooks/use-spinner.js";

afterEach(() => { cleanup(); });

describe("HomeScreen", () => {
  it("draws, at 80 by 24, the wordmark with the version beside it, the tagline under it, the Agents panel (the CLI table, its header dim, the rows in from the mark's two columns), the sync line under it, the Areas panel with the selection marked, the description of the focused area, and the hint line last", () => {
    expect(draw().lines()).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      "╭─ Agents ─────────────────────────────────────────────────────────────────────╮",
      "│   Agent                  Version               Sessions                      │",
      "│   Claude                 2.1.150                     12                      │",
      "│   Codex                  not checked                  3                      │",
      "│   OpenCode experimental  not found                    0                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Sync: finished at 10:05",
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│ ❯ 1 · Sessions (15)                                                          │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "│   5 · Restore                                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "", "",
      " Browse your catalog's sessions and open one in its native CLI.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it("draws the unframed page, today's drawing with the new mark and the dim header, one line short of the panels (19) and one column short of them (39)", () => {
    expect(draw({ height: 19 }).lines()).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      "   Agent                  Version               Sessions",
      "   Claude                 2.1.150                     12",
      "   Codex                  not checked                  3",
      "   OpenCode experimental  not found                    0",
      " Sync: finished at 10:05",
      "",
      " ❯ 1 · Sessions (15)",
      "   2 · MCP servers",
      "   3 · Skills",
      "   4 · Settings",
      "   5 · Restore",
      "", "",
      " Browse your catalog's sessions and open one in its native CLI.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
    expect(draw({ height: 20 }).lines().slice(3, 6)).toEqual(["", "╭─ Agents ─────────────────────────────────────────────────────────────────────╮", "│   Agent                  Version               Sessions                      │"]);
    expect(draw({ width: 39 }).lines().slice(0, 12)).toEqual([
      " Jarbas 0.0.0",
      " Find your sessions and keep an eye on…",
      "",
      "   Agent                  V…  Sessions",
      "   Claude                 2…        12",
      "   Codex                  n…         3",
      "   OpenCode experimental  n…         0",
      " Sync: finished at 10:05",
      "",
      " ❯ 1 · Sessions (15)",
      "   2 · MCP servers",
      "   3 · Skills",
    ]);
  });

  it("draws, at 30 by 7, only what is most important: the areas, the CLI rows that are left, and a shortened hint line, with the art, the title, and the description bar gone", () => {
    expect(draw({ width: 30, height: 7 }).lines()).toEqual([
      "   Claude                   …",
      " ❯ 1 · Sessions (15)",
      "   2 · MCP servers",
      "   3 · Skills",
      "   4 · Settings",
      "   5 · Restore",
      " enter open · q quit",
    ]);
  });

  it("shows the version it is given beside the wordmark, and in the title when the art is gone", () => {
    expect(draw({ version: "1.2.3" }).lines()[1]).toMatch(/ ▄█ {2}1\.2\.3$/);
    expect(draw({ version: "1.2.3", width: 30 }).lines().join("\n")).toContain("Jarbas 1.2.3");
  });

  it.each([
    ["running", { kind: "running" } as const, `${SPINNER_FRAMES[0]} Sync: running`], // A running sync turns a spinner (`home-screen-status.test.tsx`).
    ["manual", { kind: "manual" } as const, "Sync: manual (press r)"],
    ["skipped", { kind: "skipped", text: "Sync skipped: the catalog or config is locked. Run jarbas sync to see why." } as const, "Sync skipped: the catalog or config is locked. Run jarbas sync to see why."],
  ])("draws the sync line for a sync that is %s", (_name, sync, text) => {
    expect(draw({ sync }).lines()[10]).toBe(` ${text}`);
  });

  it("says in the Sessions detail how many sessions run, inside the Areas panel, and nothing about it when none does", () => {
    const lines = draw({ sessionCount: 15, runningCount: 3 }).lines();
    expect(lines.slice(11, 18)).toEqual([
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│ ❯ 1 · Sessions (15, 3 running)                                               │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "│   5 · Restore                                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
    ]);
    expect(draw({ sessionCount: 15, runningCount: 0 }).lines()[12]).toBe("│ ❯ 1 · Sessions (15)                                                          │");
  });

  it("drops the detail of the Sessions area before it cuts the label, and counts one session the same way", () => {
    expect(draw({ sessionCount: 1 }).lines()[12]).toBe("│ ❯ 1 · Sessions (1)                                                           │");
    expect(draw({ width: 20, height: 24 }).lines().find((line) => line.includes("Sessions") && line.includes("❯"))).toBe(" ❯ 1 · Sessions");
  });

  it("drops the art before it cuts the title: one column short of what the art header needs, the two title lines are whole and the art is gone", () => {
    const need = artLineWidth("0.0.0");
    expect(draw({ width: need }).lines()[0]).toContain("█");
    const narrow = draw({ width: need - 1 }).lines();
    expect(narrow.join("\n")).not.toContain("█");
    expect(narrow[0]).toBe(" Jarbas 0.0.0");
    // The tagline is the widest line, so one column short it is cut by the screen (never wrapped), as it would be with the art.
    expect(narrow[1]).toBe(" Find your sessions and keep an eye on your coding agent…");
  });

  it("drops the art before it cuts the title when the height is short: at 13 lines the title and the tagline are the two lines at the top", () => {
    const lines = draw({ height: 13 }).lines();
    expect(lines.slice(0, 2)).toEqual([" Jarbas 0.0.0", " Find your sessions and keep an eye on your coding agents."]);
    expect(lines.join("\n")).not.toContain("█");
  });

  it.each([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 15, 16, 17, 18, 19, 20, 24])("fills exactly %i lines, and every line fits the width, at 80, 40, 39, and 30 columns, with both panels or none", (height) => {
    for (const width of [80, 40, 39, 30]) {
      const lines = draw({ height, width }).lines();
      expect(lines, `${String(height)}x${String(width)}`).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
      const tops = lines.filter((line) => line.startsWith("╭"));
      expect(tops.length, `panels at ${String(height)}x${String(width)}`).toBe(width >= 40 && height >= (width >= artLineWidth("0.0.0") ? 20 : 19) ? 2 : 0); // Without the art the page is a line shorter, and so are the panels' needs.
      expect(lines.filter((line) => line.startsWith("╰")), `closed at ${String(height)}x${String(width)}`).toHaveLength(tops.length);
    }
  });

  it("shows the one short line of the focused area, dim, directly above the hint line, follows the focus, and leaves the bar out before it takes a row from the rest", async () => {
    const view = draw();
    expect(view.lines().slice(-3)).toEqual(["", " Browse your catalog's sessions and open one in its native CLI.", " enter open · r sync · ? details · ↑↓ jk move · q quit"]);
    await press(view.stdin, "j", "j", "j");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(" Choose which CLIs and features Jarbas may use."); });
    // 17 lines hold everything with the bar, and 16 everything but the bar: the bar is the first thing to go.
    expect(draw({ height: 17 }).lines().at(-2)).toBe(" Browse your catalog's sessions and open one in its native CLI.");
    const small = draw({ height: 16 }).lines();
    expect(small.join("\n")).not.toContain("Browse your catalog");
    expect(small.find((line) => line.includes("Sync:"))).toBeDefined();
    expect(small.filter((line) => /^ [❯ ] \d /.test(line))).toHaveLength(5);
  });

  describe("the details popup", () => {
    const popupTitle = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("╭─ ") && !/^╭─ (Agents|Areas) /.test(line)) ?? "";

    it("opens on ? as a framed box at the bottom, titled with the focused area, with Home still drawn above it and the art dropped to make room", async () => {
      const view = draw();
      expect(view.lines()[0]).toBe("   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Sessions ─+╮$/); });
      const lines = view.lines();
      expect(lines).toHaveLength(24);
      expect(lines.join("\n")).not.toContain("█"); // The art went first.
      expect(lines.find((line) => /^ [❯ ] 1 /.test(line))).toMatch(/^ ❯ 1 · Sessions/);
      expect(lines.find((line) => line.startsWith("   Claude"))).toBeDefined(); // The table is still there.
      expect(lines.join("\n")).toContain("│ Enter opens the session in its native CLI in this terminal. o picks another");
      expect(lines.join("\n")).not.toContain("Browse your catalog's sessions"); // The popup took the bar's place.
      expect(lines.at(-2)).toMatch(/^╰─+╯$/);
      expect(lines.at(-1)).toBe(" ↑↓ jk scroll · ? back");
    });

    it("closes on ? or Escape, takes no other Home key while it is open, and opens nothing", async () => {
      const view = draw();
      await press(view.stdin, "j", "?");
      await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
      await press(view.stdin, "1", ENTER, "r", "q"); // None of Home's keys reaches Home while its details are open.
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
      expect(view.lines().find((line) => /^│ ❯ 2 /.test(line))).toMatch(/^│ ❯ 2 · MCP servers +│$/); // The panels are back with the popup.
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
      await press(view.stdin, KITTY.escape); // Written once.
      await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
      expect(view.onOpenArea).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("scrolls when the text does not fit the height, with `+N more` in the last row, and covers the whole screen when the height is too small for a popup", async () => {
      const view = draw({ height: 11 });
      await press(view.stdin, "?"); // Sessions: 11 lines hold the hint, five areas, and 5 rows of popup.
      await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Sessions ─+╮$/); });
      const body = (): string[] => view.lines().filter((line) => line.startsWith("│ ")).map((line) => line.slice(2, -2).trimEnd());
      expect(body()).toHaveLength(3);
      expect(body()[2]).toMatch(/^\+\d+ more$/);
      await press(view.stdin, "j", "j", "j", "j", "j", "j", "j", "j");
      await vi.waitFor(() => { expect(body().join("\n")).not.toContain("more"); });
      expect(body().at(-1)).toBe("only and never copies a conversation.");
      const full = draw({ height: 6 });
      await press(full.stdin, "?");
      await vi.waitFor(() => { expect(full.lines()[0]).toBe(" Sessions"); });
      expect(full.lines()).toHaveLength(6);
      expect(popupTitle(full)).toBe("");
    });
  });

  it("keeps the selected area on screen when only one line of areas fits", async () => {
    const view = draw({ height: 2, width: 40 });
    expect(view.lines()[0]).toContain("1 · Sessions");
    await press(view.stdin, "j", "j", "j");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("4 · Settings"); });
  });
});
