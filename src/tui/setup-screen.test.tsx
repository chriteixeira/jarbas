import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { Provider } from "../catalog/catalog.js";
import { ARROW_DOWN, ENTER, ESCAPE, KITTY, PAGE_DOWN, press, pressUntil } from "../../test/tui-fixtures.js";
import { SetupScreen } from "./setup-screen.js";
import type { SetupScreenProps } from "./setup-screen.js";
import { SETUP_ITEMS, welcomeLines } from "./setup-items.js";
import { cellWidth } from "./text.js";

afterEach(() => { cleanup(); });

const DEFAULTS = { clis: ["claude-code", "codex"] as Provider[], features: ["sync" as const] };
const FOUND = new Set<Provider>(["claude-code", "codex"]);

/** The line of an option (it has a checkbox), as `> [x] Codex`. */
const opt = (view: { lines: () => string[] }, label: string): string => view.lines().find((line) => line.includes(label) && /\[[x ]\]/.test(line)) ?? "";

function draw(props: Partial<SetupScreenProps> = {}) {
  const onSave = vi.fn();
  const onLeave = vi.fn();
  const onQuit = vi.fn();
  const view = render(<SetupScreen initial={DEFAULTS} installed={FOUND} first height={24} width={80} version="0.0.0" active onSave={onSave} onLeave={onLeave} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onSave, onLeave, onQuit, lines };
}

describe("SetupScreen", () => {
  it("draws, at 80 by 24 on the first start, the art header, the welcome line, the two lists with their labels, the description bar of the focused option, and the hints", () => {
    expect(draw().lines()).toEqual([
      "         /\\",
      "        /  \\   /\\     Mirante 0.0.0",
      "       /    \\ /  \\    Find and open your coding agent sessions.",
      "      /      /    \\",
      "     /      /      \\",
      "",
      " Welcome to Mirante.",
      "",
      " Before you start, choose what Mirante may read.",
      " It keeps only session metadata, and only shows MCP server names and types.",
      " It never copies conversations, secrets, or tokens. Titles come from each CLI.",
      "",
      " CLIs",
      " > [x] Claude Code",
      "   [x] Codex",
      "   [ ] OpenCode  experimental  (not found)",
      "",
      " Features",
      "   [x] Sync sessions",
      "   [ ] Read MCP servers",
      " ──────────────────────────────────────────────────────────────────────────────",
      " Lists your Claude Code sessions and runs claude --version at start.",
      " ──────────────────────────────────────────────────────────────────────────────",
      " space toggle · ? details · enter save · ↑↓ jk move · q quit",
    ]);
  });

  it("has the welcome block pinned, and no art, no welcome block, and the title Settings, when it is opened from Home", () => {
    expect(welcomeLines()).toEqual([
      "Welcome to Mirante.",
      "Before you start, choose what Mirante may read.",
      "It keeps only session metadata, and only shows MCP server names and types.",
      "It never copies conversations, secrets, or tokens. Titles come from each CLI.",
    ]);
    const settings = draw({ first: false }).lines();
    expect(settings.slice(0, 4)).toEqual([" Settings", "", " CLIs", " > [x] Claude Code"]);
    expect(settings.join("\n")).not.toContain("Welcome");
    expect(settings.join("\n")).not.toContain("/\\");
  });

  it("drops the art first when the height or the width is short, then the welcome block from its last line upward, before the description bar and any option line", () => {
    const noArt = (lines: string[]): boolean => !lines.join("\n").includes("/\\");
    const has = (lines: string[], text: string): boolean => lines.join("\n").includes(text);
    const full = draw({ height: 23 }).lines(); // One line short of the art: the whole block stays.
    expect(noArt(full)).toBe(true);
    expect(full[0]).toBe(" Set up Mirante");
    expect(has(full, "Titles come from each CLI.")).toBe(true);
    expect(draw({ height: 24 }).lines()[0]).toBe("         /\\");
    const narrow = draw({ width: 60 }).lines(); // Less than the art and its text need.
    expect(noArt(narrow)).toBe(true);
    expect(narrow[0]).toBe(" Set up Mirante");
    expect(has(narrow, "Lists your Claude Code")).toBe(true);
    // Each line fewer, from the last one up; the title line goes last of the block.
    expect([19, 18, 17, 15, 14].map((height) => ["Titles come from each CLI.", "only shows MCP server names", "choose what Mirante may read", "Welcome to Mirante."].filter((text) => has(draw({ height }).lines(), text)).length)).toEqual([4, 3, 2, 1, 0]);
    const short = draw({ height: 13 }).lines(); // The block, the blank line, and the title are gone: the bar and every option stay.
    expect(has(short, "Welcome")).toBe(false);
    expect(has(short, "Lists your Claude Code")).toBe(true);
    expect(short.filter((line) => /\[[x ]\]/.test(line))).toHaveLength(5);
  });

  it("is called Settings, with esc back in the hints, when it is opened from Home", () => {
    const lines = draw({ first: false }).lines();
    expect(lines[0]).toBe(" Settings");
    expect(lines.at(-1)).toBe(" space toggle · ? details · enter save · ↑↓ jk move · esc back · q quit");
  });

  it("shows `(not found)` on a CLI that is not installed, whatever its box says, and never on a feature", () => {
    const lines = draw({ initial: { clis: ["opencode"], features: [] }, installed: new Set() }).lines();
    expect(lines.filter((line) => line.includes("(not found)"))).toEqual([
      " > [ ] Claude Code  (not found)", "   [ ] Codex  (not found)", "   [x] OpenCode  experimental  (not found)",
    ]);
    expect(lines.find((line) => line.includes("Sync sessions"))).toBe("   [ ] Sync sessions");
  });

  it("moves through both lists as one on the arrows, j and k, and the description follows the focus", async () => {
    const view = draw();
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(opt(view, "Codex")).toBe(" > [x] Codex"); });
    expect(view.lines().at(-3)).toBe(" Lists Codex sessions. Starting Codex may update its own files in ~/.codex.");
    await press(view.stdin, "j", ARROW_DOWN, "j");
    await vi.waitFor(() => { expect(opt(view, "Read MCP servers")).toBe(" > [ ] Read MCP servers"); }); // The last option: the next down clamps.
    await press(view.stdin, "j", "k");
    await vi.waitFor(() => { expect(opt(view, "Sync sessions")).toBe(" > [x] Sync sessions"); });
  });

  it("checks and unchecks with space, a not-found CLI included, and Enter saves exactly what is checked, in the order of the screen", async () => {
    const view = draw();
    await press(view.stdin, " "); // Claude Code off.
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe(" > [ ] Claude Code"); });
    await press(view.stdin, "j", "j", " "); // OpenCode, not found, on.
    await vi.waitFor(() => { expect(opt(view, "OpenCode")).toBe(" > [x] OpenCode  experimental  (not found)"); });
    await press(view.stdin, "j", "j", " "); // Read MCP servers on.
    await vi.waitFor(() => { expect(opt(view, "Read MCP servers")).toBe(" > [x] Read MCP servers"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onSave).toHaveBeenCalledWith({ clis: ["codex", "opencode"], features: ["sync", "mcp"] });
  });

  it("saves the defaults it was given when nothing is changed, in the kitty Enter form too", async () => {
    const view = draw();
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledWith(DEFAULTS); });
    expect(view.onQuit).not.toHaveBeenCalled();
  });

  it("counts keys written in the same tick one by one: a move and a toggle right behind it act on the option the move reached", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(opt(view, "Claude Code")).toBe(" > [x] Claude Code"); }); // It takes keys.
    view.stdin.write("j");
    view.stdin.write(" ");
    view.stdin.write(" ");
    view.stdin.write(" ");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onSave).toHaveBeenCalledWith({ clis: ["claude-code"], features: ["sync"] }); // Codex toggled three times: off.
  });

  it("does nothing on Escape the first time (there is nowhere to go back to), leaves on Escape from Home's Settings, and quits on q in both", async () => {
    const first = draw();
    await press(first.stdin, ESCAPE, KITTY.escape, "q");
    await vi.waitFor(() => { expect(first.onQuit).toHaveBeenCalledOnce(); });
    expect(first.onLeave).not.toHaveBeenCalled();
    expect(first.onSave).not.toHaveBeenCalled();
    const settings = draw({ first: false });
    await press(settings.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(settings.onLeave).toHaveBeenCalledOnce(); });
    await press(settings.stdin, "q");
    await vi.waitFor(() => { expect(settings.onQuit).toHaveBeenCalledOnce(); });
    expect(settings.onSave).not.toHaveBeenCalled();
  });

  it("ignores every key while the shell is busy and shows only the Ctrl+C hint, and while the shell has taken them in the same tick, and takes them again when it has not", async () => {
    const busy = draw({ active: false });
    await press(busy.stdin, ENTER, " ", "q", "j", "?");
    expect(busy.lines().at(-1)).toBe(" ctrl+c quit");
    expect(busy.onSave).not.toHaveBeenCalled();
    expect(busy.onQuit).not.toHaveBeenCalled();
    let taken = true;
    const view = draw({ blocked: () => taken });
    await press(view.stdin, ENTER, " ", "q", ESCAPE);
    taken = false;
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
    expect(view.onSave).not.toHaveBeenCalled();
    expect(opt(view, "Claude Code")).toBe(" > [x] Claude Code");
  });

  it("shows a failure text, in the place of the description, and keeps the checked boxes", () => {
    const lines = draw({ notice: "The setup could not be saved: the config file could not be used." }).lines();
    expect(lines.at(-3)).toBe(" The setup could not be saved: the config file could not be used.");
    expect(lines.at(-4)).toMatch(/^ ─+$/);
    expect(lines.at(-2)).toMatch(/^ ─+$/);
    expect(lines.find((line) => line.includes("Claude Code"))).toBe(" > [x] Claude Code");
  });

  it("shows the failure on the hint row when the description bar does not fit, so a failed save is never silent", () => {
    const notice = "The setup could not be saved: the config file could not be used.";
    expect(draw({ notice, height: 9 }).lines().at(-1)).toBe(` ${notice}`);
    expect(draw({ notice, height: 14 }).lines().at(-1)).toContain("space toggle"); // The bar has room: the hints stay.
    expect(draw({ notice, height: 14 }).lines().at(-3)).toBe(` ${notice}`);
    expect(draw({ height: 9 }).lines().at(-1)).toContain("space toggle");
  });

  describe("the details popup", () => {
    const popupTitle = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("╭─ ")) ?? "";

    it("opens on ? as a framed box at the bottom, titled with the focused option, with the lists still above it and the description bar gone", async () => {
      const view = draw({ first: false });
      await press(view.stdin, "j", "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Codex ─+╮$/); });
      const lines = view.lines();
      expect(lines).toHaveLength(24);
      expect(opt(view, "Codex")).toBe(" > [x] Codex");
      expect(opt(view, "Read MCP servers")).toBe("   [ ] Read MCP servers");
      const text = lines.join("\n");
      expect(text).toContain("│ Mirante starts the local codex program in its app-server mode with plugins");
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
      expect(view.lines()[0]).toBe("         /\\");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toMatch(/^╭─ Claude Code ─+╮$/); });
      expect(view.lines().join("\n")).not.toContain("/\\");
      expect(view.lines().join("\n")).not.toContain("Welcome"); // The welcome block is hidden while the popup is open.
      expect(opt(view, "Claude Code")).toBe(" > [x] Claude Code");
      expect(view.lines()).toHaveLength(24);
    });

    it("takes no option key while it is open: space, Enter, and q do nothing, and the checked boxes are as they were", async () => {
      const view = draw();
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).not.toBe(""); });
      await press(view.stdin, " ", ENTER, "q");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(popupTitle(view)).toBe(""); });
      expect(opt(view, "Claude Code")).toBe(" > [x] Claude Code");
      expect(view.onSave).not.toHaveBeenCalled();
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("scrolls when the text does not fit, says how many lines are hidden, and keeps the last page full", async () => {
      const view = draw({ height: 14, first: false, initial: { clis: [], features: [] } });
      await press(view.stdin, "j", "j", "?"); // OpenCode: the longest text. 14 lines hold five options, the hint line, and 8 rows of popup.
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
      expect(opt(tight, "Read MCP servers")).toBe(" > [ ] Read MCP servers");
      const full = draw({ height: 6, first: false });
      await press(full.stdin, "j", "?");
      await vi.waitFor(() => { expect(full.lines()[0]).toBe(" Codex"); });
      expect(full.lines()).toHaveLength(6);
      expect(full.lines().at(-1)).toBe(" ↑↓ jk scroll · ? back");
      expect(popupTitle(full)).toBe("");
    });
  });

  describe("at small sizes", () => {
    it.each([0, 1, 2, 3, 5, 6, 8, 9, 10, 12, 13, 14, 20])("fills exactly %i lines, and every line fits the width, at 80 and at 30 columns", (height) => {
      for (const width of [80, 30]) {
        const lines = draw({ height, width }).lines();
        expect(lines, `${String(height)}x${String(width)}`).toHaveLength(Math.max(height, 1));
        for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
      }
    });

    it("drops the description bar, then the title and headings, before an option line: at 5 lines only the five options and the hints are left, and with fewer the window follows the focus", async () => {
      expect(draw({ height: 6 }).lines().slice(0, 5)).toEqual([" > [x] Claude Code", "   [x] Codex", "   [ ] OpenCode  experimental  (not found)", "   [x] Sync sessions", "   [ ] Read MCP servers"]);
      const view = draw({ height: 3 });
      expect(view.lines().slice(0, 2)).toEqual([" > [x] Claude Code", "   [x] Codex"]);
      await press(view.stdin, "j", "j", "j");
      await vi.waitFor(() => { expect(view.lines().slice(0, 2)).toEqual(["   [ ] OpenCode  experimental  (not found)", " > [x] Sync sessions"]); });
    });
  });
});
