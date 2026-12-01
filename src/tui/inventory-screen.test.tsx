import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { InventoryRow } from "../inventory/rows.js";
import { ALT_Q, CTRL_A, ENTER, ESCAPE, KITTY, press } from "../../test/tui-fixtures.js";
import { InventoryScreen } from "./inventory-screen.js";
import type { InventoryScreenProps } from "./inventory-screen.js";
import { cellWidth } from "./text.js";

afterEach(() => { cleanup(); });

const ROWS: InventoryRow[] = [
  { provider: "claude-code", installed: "yes", version: "2.1.150", sessions: 12, lastUsed: "2026-11-20T08:30:00.000Z" },
  { provider: "codex", installed: "yes", version: "not checked", sessions: 3, lastUsed: "2026-11-18T10:00:00.000Z" },
  { provider: "opencode", installed: "not found", version: "", sessions: 0 },
];

function draw(props: Partial<InventoryScreenProps> = {}) {
  const onClose = vi.fn();
  const onQuit = vi.fn();
  const view = render(<InventoryScreen rows={ROWS} height={8} width={80} timeZone="UTC" onClose={onClose} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onClose, onQuit, lines };
}

describe("InventoryScreen", () => {
  it("draws the Inventory box with the header, one row per provider, and the key hints, filling the height", () => {
    const { lines } = draw({ height: 9 });
    expect(lines()).toHaveLength(9);
    expect(lines()[0]).toMatch(/^╭─ Inventory ─+╮$/);
    expect(lines()[1]).toBe(`│ ${"Agent     Installed  Version               Sessions  Last used".padEnd(76)} │`);
    expect(lines()[2]).toContain("Claude    yes        2.1.150");
    expect(lines()[2]).toContain("12  20/11/26 08:30");
    expect(lines()[3]).toContain("Codex     yes        not checked");
    expect(lines()[4]).toContain("OpenCode  not found");
    expect(lines()[5]).toMatch(/^╰─+╯$/);
    expect(lines()[8]).toBe(" i back · esc back · q quit");
  });

  it("shows `checking` while a version is on its way", () => {
    const { lines } = draw({ rows: [{ provider: "claude-code", installed: "", version: "checking", sessions: 0 }, ...ROWS.slice(1)] });
    expect(lines()[2]).toContain("checking");
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 12])("fills exactly %i lines at 80 columns and never wraps", (height) => {
    const lines = draw({ height }).lines();
    expect(lines).toHaveLength(Math.max(height, 1));
    if (height === 0) return;
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(80);
  });

  it("keeps every row on one line at 80 columns, also with a long version", () => {
    const lines = draw({ height: 8, rows: ROWS.map((row) => ({ ...row, version: "2.1.150-beta.1234567890.abcdef.ghijkl" })) }).lines();
    expect(lines).toHaveLength(8);
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(80);
    expect(lines[2]).toContain("…");
  });

  it("holds at a narrow width", () => {
    const lines = draw({ width: 30, height: 8 }).lines();
    expect(lines).toHaveLength(8);
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(30);
  });

  it("at height 1 keeps only the key hints, at height 2 the first provider as well", () => {
    expect(draw({ height: 1 }).lines()).toEqual([" i back · esc back · q quit"]);
    const two = draw({ height: 2 }).lines();
    expect(two[0]).toContain("Claude");
    expect(two).not.toContain("Codex");
  });

  describe("keys", () => {
    it.each([["i", "i"], ["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("close on %s", async (_name, key) => {
      const view = draw();
      await press(view.stdin, key);
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("quit on q", async () => {
      const view = draw();
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onClose).not.toHaveBeenCalled();
    });

    it.each([["Enter", ENTER], ["j", "j"], ["r", "r"], ["s", "s"], ["o", "o"], ["a", "a"], ["/", "/"], ["a paste of ii", "ii"], ["I", "I"], ["Ctrl+A", CTRL_A], ["Alt+Q", ALT_Q], ["Ctrl+C", "\u0003"]])("ignore %s", async (_name, key) => {
      const view = draw();
      // `i` after it is the positive marker: its close is the proof that the key before it was handled, and did nothing.
      await press(view.stdin, key, "i");
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
    });
  });
});
