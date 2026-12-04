import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, KITTY, PAGE_DOWN, press } from "../../../../test/tui-fixtures.js";
import { draw, opt } from "../../../../test/setup-screen-fixtures.js";
import { SETUP_ITEMS } from "./setup-items.js";

afterEach(() => { cleanup(); });

describe("the details popup", () => {
  const popupTitle = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("╭─ ") && !/^╭─ (CLIs|Features) /.test(line)) ?? "";

  it("opens on ? as a framed box at the bottom, titled with the focused option, with the lists still above it and the description bar gone", async () => {
    const view = draw({ first: false });
    await press(view.stdin, "j", "?");
    await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Codex ─+╮$/); });
    const lines = view.lines();
    expect(lines).toHaveLength(24);
    expect(opt(view, "Codex")).toBe("❯ [x] Codex");
    expect(opt(view, "Read MCP servers")).toBe("  [ ] Read MCP servers");
    const text = lines.join("\n");
    expect(text).toContain("│ Jarbas starts the local codex program in its app-server mode with plugins");
    expect(text).toContain("may update its own housekeeping files in ~/.codex when it is started.");
    expect(text).not.toContain("Lists Codex sessions"); // The popup took the bar's place.
    expect(lines.at(-2)).toMatch(/^╰─+╯$/);
    expect(lines.at(-1)).toBe(" ↑↓ jk scroll · ? back");
  });

  it("closes on ? or Escape, once each, without leaving or saving, and the bar is back", async () => {
    const view = draw({ first: false });
    await press(view.stdin, "j", "?");
    await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
    expect(view.lines().join("\n")).toContain("Lists Codex sessions. Starting Codex may update its own files in ~/.codex.");
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
    await press(view.stdin, KITTY.escape); // Written once: a second one would leave the screen.
    await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
    expect(view.onLeave).not.toHaveBeenCalled();
    expect(view.onSave).not.toHaveBeenCalled();
  });

  it("drops the art header first to make room on the first start, and keeps the lists", async () => {
    const view = draw();
    expect(view.lines()[0]).toBe("   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀");
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Claude Code ─+╮$/); });
    expect(view.lines().join("\n")).not.toContain("█");
    expect(view.lines().join("\n")).not.toContain("Welcome"); // The welcome block is hidden while the popup is open.
    expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code");
    expect(view.lines()).toHaveLength(24);
  });

  it("takes no option key while it is open: space, Enter, and q do nothing, and the checked boxes are as they were", async () => {
    const view = draw();
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
    await press(view.stdin, " ", ENTER, "q");
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
    expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code");
    expect(view.onSave).not.toHaveBeenCalled();
    expect(view.onQuit).not.toHaveBeenCalled();
  });

  it("scrolls when the text does not fit, says how many lines are hidden, and keeps the last page full", async () => {
    const view = draw({ height: 15, first: false, initial: { clis: [], features: [] } });
    await press(view.stdin, "j", "j", "?"); // OpenCode: the longest text. 15 lines hold six options, the hint line, and 8 rows of popup.
    await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ OpenCode ─+╮$/); });
    const all = SETUP_ITEMS[2]?.texts.details ?? [];
    const body = (): string[] => view.lines().filter((line) => line.startsWith("│ ")).map((line) => line.slice(2, -2).trimEnd());
    expect(body()).toHaveLength(6);
    expect(body()[0]).toBe(all[0]);
    expect(body()[5]).toBe(`+${String(all.length - 5)} more`);
    await press(view.stdin, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN);
    await vi.waitFor(() => { expect(body().at(-1)).toBe(all.at(-1)); });
    expect(body().join("\n")).not.toContain("more");
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(body().at(-1)).toBe("+2 more"); }); // One line up: the last one is hidden again, and the row says so.
    expect(body().at(-2)).toBe(all.at(-3));
  });

  it("keeps the focused option on screen when the height is tight, and covers the whole screen only when even that leaves too few lines", async () => {
    const tight = draw({ height: 9, first: false });
    await press(tight.stdin, "j", "j", "j", "j", "?"); // Focus on the last option.
    await vi.waitFor(() => { expect(popupTitle(tight)).toMatch(/^╭─ Read MCP servers ─+╮$/); });
    expect(tight.lines()).toHaveLength(9);
    expect(opt(tight, "Read MCP servers")).toBe("❯ [ ] Read MCP servers");
    const full = draw({ height: 6, first: false });
    await press(full.stdin, "j", "?");
    await vi.waitFor(() => { expect(full.lines()[0]).toBe(" Codex"); });
    expect(full.lines()).toHaveLength(6);
    expect(full.lines().at(-1)).toBe(" ↑↓ jk scroll · ? back");
    expect(popupTitle(full)).toBe("");
  });
});
