import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { InventoryRow } from "../inventory/rows.js";
import { ALT_Q, ARROW_DOWN, ARROW_UP, CTRL_Q, ENTER, ESCAPE, KITTY, press, pressUntil } from "../../test/tui-fixtures.js";
import { HomeScreen } from "./home-screen.js";
import type { HomeScreenProps } from "./home-screen.js";
import { artLineWidth } from "./home-lines.js";
import { cellWidth } from "./text.js";

afterEach(() => { cleanup(); });

const ROWS: InventoryRow[] = [
  { provider: "claude-code", installed: "yes", version: "2.1.150", sessions: 12, lastUsed: "2026-11-20T08:30:00.000Z" },
  { provider: "codex", installed: "yes", version: "not checked", sessions: 3, lastUsed: "2026-11-18T10:00:00.000Z" },
  { provider: "opencode", installed: "not found", version: "", sessions: 0 },
];
const SYNC = { kind: "finished", at: "2026-12-01T10:05:00.000Z", notices: 0 } as const;

function draw(props: Partial<HomeScreenProps> = {}) {
  const onOpenArea = vi.fn();
  const onReload = vi.fn();
  const onQuit = vi.fn();
  const view = render(<HomeScreen rows={ROWS} sessionCount={15} sync={SYNC} height={24} width={80} timeZone="UTC" version="0.0.0" active onOpenArea={onOpenArea} onReload={onReload} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onOpenArea, onReload, onQuit, lines };
}

describe("HomeScreen", () => {
  it("draws, at 80 by 24, the art with the title and tagline, the CLI table, the sync line, the numbered areas, and the hint line last", () => {
    expect(draw().lines()).toEqual([
      "         /\\",
      "        /  \\   /\\     Mirante 0.0.0",
      "       /    \\ /  \\    Find and open your coding agent sessions.",
      "      /      /    \\",
      "     /      /      \\",
      "",
      " Agent                  Installed  Version             Sessions  Last used",
      " Claude                 yes        2.1.150                   12  20/11/26 08:30",
      " Codex                  yes        not checked                3  18/11/26 10:00",
      " OpenCode experimental  not found                             0",
      " Sync: finished at 10:05",
      "",
      " > 1 Sessions                                                       15 sessions",
      "   2 MCP servers",
      "   3 Settings",
      "", "", "", "", "",
      " ──────────────────────────────────────────────────────────────────────────────",
      " Browse your catalog's sessions and open one in its native CLI.",
      " ──────────────────────────────────────────────────────────────────────────────",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it("draws, at 30 by 6, only what is most important: the areas, the CLI rows that are left, and a shortened hint line, with the art, the title, and the description bar gone", () => {
    expect(draw({ width: 30, height: 6 }).lines()).toEqual([
      " Claude                 yes …",
      " Codex                  yes …",
      " > 1 Sessions     15 sessions",
      "   2 MCP servers",
      "   3 Settings",
      " enter open · q quit",
    ]);
  });

  it("shows the version it is given in the title", () => {
    expect(draw({ version: "1.2.3" }).lines()[1]).toContain("Mirante 1.2.3");
  });

  it.each([
    ["running", { kind: "running" } as const, "Sync: running"],
    ["manual", { kind: "manual" } as const, "Sync: manual (press r)"],
    ["skipped", { kind: "skipped", text: "Sync skipped: the catalog or config is locked. Run mirante sync to see why." } as const, "Sync skipped: the catalog or config is locked. Run mirante sync to see why."],
  ])("draws the sync line for a sync that is %s", (_name, sync, text) => {
    expect(draw({ sync }).lines()[10]).toBe(` ${text}`);
  });

  it("drops the detail of the Sessions area before it cuts the label, and counts one session in the singular", () => {
    expect(draw({ sessionCount: 1 }).lines()[12]).toMatch(/^ > 1 Sessions\s+1 session$/);
    expect(draw({ width: 20, height: 24 }).lines().find((line) => line.includes("Sessions") && line.includes(">"))).toBe(" > 1 Sessions");
  });

  it("drops the art before it cuts the title: one column short of what the art and the whole text need, the title is whole and the art is gone", () => {
    const need = artLineWidth("0.0.0");
    expect(draw({ width: need }).lines()[0]).toContain("/\\");
    const narrow = draw({ width: need - 1 }).lines();
    expect(narrow.join("\n")).not.toContain("/\\");
    expect(narrow[0]).toBe(" Mirante 0.0.0");
    expect(narrow[1]).toBe(" Find and open your coding agent sessions.");
  });

  it.each([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 15, 24])("fills exactly %i lines, and every line fits the width, at 80 and at 30 columns", (height) => {
    for (const width of [80, 30]) {
      const lines = draw({ height, width }).lines();
      expect(lines, `${String(height)}x${String(width)}`).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
    }
  });

  it("shows the one short line of the focused area between two dividers above the hint line, follows the focus, and leaves the whole bar out before it takes a row from the rest", async () => {
    const view = draw();
    expect(view.lines().slice(-4, -1)).toEqual([
      " ──────────────────────────────────────────────────────────────────────────────",
      " Browse your catalog's sessions and open one in its native CLI.",
      " ──────────────────────────────────────────────────────────────────────────────",
    ]);
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(view.lines().at(-3)).toBe(" Choose which CLIs and features Mirante may use."); });
    // 18 lines hold everything but the bar: the bar is the first thing to go, both dividers with it.
    const small = draw({ height: 18 }).lines();
    expect(small.join("\n")).not.toContain("─────");
    expect(small.find((line) => line.includes("Sync:"))).toBeDefined();
    expect(small.filter((line) => /^ [> ] \d /.test(line))).toHaveLength(3);
  });

  describe("the details popup", () => {
    const popupTitle = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("╭─ ")) ?? "";

    it("opens on ? as a framed box at the bottom, titled with the focused area, with Home still drawn above it and the art dropped to make room", async () => {
      const view = draw();
      expect(view.lines()[0]).toBe("         /\\");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Sessions ─+╮$/); });
      const lines = view.lines();
      expect(lines).toHaveLength(24);
      expect(lines.join("\n")).not.toContain("/\\"); // The art went first.
      expect(lines.find((line) => /^ [> ] 1 /.test(line))).toMatch(/^ > 1 Sessions/);
      expect(lines.find((line) => line.startsWith(" Claude"))).toBeDefined(); // The table is still there.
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
      expect(view.lines().find((line) => /^ [> ] 2 /.test(line))).toBe(" > 2 MCP servers");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
      await press(view.stdin, KITTY.escape); // Written once.
      await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
      expect(view.onOpenArea).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("scrolls when the text does not fit the height, with `+N more` in the last row, and covers the whole screen when the height is too small for a popup", async () => {
      const view = draw({ height: 9 });
      await press(view.stdin, "?"); // Sessions: 9 lines hold the hint, three areas, and 5 rows of popup.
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
    expect(view.lines()[0]).toContain("1 Sessions");
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("3 Settings"); });
  });

  describe("keys", () => {
    it("opens the selected area on Enter, in its legacy and its kitty form, starting with Sessions", async () => {
      const view = draw();
      await press(view.stdin, ENTER, KITTY.enter);
      await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledTimes(2); });
      expect(view.onOpenArea.mock.calls).toEqual([["sessions"], ["sessions"]]);
    });

    it.each([["arrow down", ARROW_DOWN], ["j", "j"]])("moves the selection down on %s and opens that area, and up again on the other keys", async (_name, down) => {
      const view = draw();
      await press(view.stdin, down);
      await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^ {3}1 Sessions/); });
      expect(view.lines()[13]).toMatch(/^ > 2 MCP servers/);
      await press(view.stdin, ENTER);
      await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("mcp"); });
      await press(view.stdin, down, ARROW_UP, ARROW_UP);
      await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^ > 1 Sessions/); });
      await press(view.stdin, "j", "k");
      await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^ > 1 Sessions/); });
    });

    it("counts two moves written in the same tick as two, and Enter after them opens the area they reached", async () => {
      const view = draw();
      await pressUntil(view.stdin, "k", () => { expect(view.lines()[12]).toMatch(/^ > 1 Sessions/); }); // Home takes keys.
      view.stdin.write("j");
      view.stdin.write("j");
      view.stdin.write("j"); // Clamped: the third one stays on the last area.
      view.stdin.write("k");
      view.stdin.write("k");
      view.stdin.write(ENTER);
      await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
    });

    it("opens an area on its digit, and does nothing for a digit that is no area, a paste of digits, or zero", async () => {
      const view = draw();
      await press(view.stdin, "2", "4", "0", "12", "3", "1");
      await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledTimes(3); });
      expect(view.onOpenArea.mock.calls).toEqual([["mcp"], ["settings"], ["sessions"]]);
    });

    it("syncs on r and quits on q, and neither opens an area", async () => {
      const view = draw();
      await press(view.stdin, "r", "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onReload).toHaveBeenCalledOnce();
      expect(view.onOpenArea).not.toHaveBeenCalled();
    });

    it.each([["Escape", ESCAPE], ["the kitty Escape", KITTY.escape], ["Shift+Enter", KITTY.shiftEnter], ["Ctrl+Enter", KITTY.ctrlEnter], ["Ctrl+Q", CTRL_Q], ["Alt+Q", ALT_Q], ["a paste of rr", "rr"], ["i", "i"]])("ignores %s", async (_name, key) => {
      const view = draw();
      // `q` after it is the positive marker: its quit is the proof that the key before it was handled, and did nothing.
      await press(view.stdin, key, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.onOpenArea).not.toHaveBeenCalled();
    });

    it("ignores every key while the shell is busy, and shows only the Ctrl+C hint", async () => {
      const view = draw({ active: false });
      await press(view.stdin, ENTER, "1", "r", "q", "j");
      expect(view.lines().at(-1)).toBe(" ctrl+c quit");
      expect(view.onOpenArea).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("ignores every key while the shell has taken them in the same tick (blocked), and takes them again when it has not", async () => {
      let taken = true;
      const view = draw({ blocked: () => taken });
      await press(view.stdin, ENTER, "1", "r", "q");
      taken = false;
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onOpenArea).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
    });

    it("draws nothing and ignores every key while hidden, and shows the same selection again when it is shown", async () => {
      const view = draw();
      await press(view.stdin, "j");
      await vi.waitFor(() => { expect(view.lines()[13]).toMatch(/^ > 2 MCP servers/); });
      const before = view.lines();
      const props = { rows: ROWS, sessionCount: 15, sync: SYNC, height: 24, width: 80, timeZone: "UTC", version: "0.0.0", active: true, onOpenArea: view.onOpenArea, onReload: view.onReload, onQuit: view.onQuit };
      view.rerender(<HomeScreen {...props} hidden />);
      await vi.waitFor(() => { expect((view.lastFrame() ?? "").trim()).toBe(""); });
      await press(view.stdin, ENTER, "1", "r", "q", "k");
      view.rerender(<HomeScreen {...props} />);
      await vi.waitFor(() => { expect(view.lines()).toEqual(before); });
      expect(view.onOpenArea).not.toHaveBeenCalled();
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.onQuit).not.toHaveBeenCalled();
    });
  });
});
