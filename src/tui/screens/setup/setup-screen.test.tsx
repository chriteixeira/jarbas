import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, ENTER, ESCAPE, KITTY, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { DEFAULTS, draw, opt } from "../../../../test/setup-screen-fixtures.js";
import { artLineWidth } from "../../components/terminal-art.js";
import { welcomeLines } from "./setup-items.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

describe("SetupScreen", () => {
  it("draws, at 80 by 25 on the first start, the art header, the welcome block, the CLIs and Options panels, the description bar of the focused option, and the hints", () => {
    expect(draw({ height: 25 }).lines()).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      " Welcome to Jarbas.",
      " Before you start, choose what Jarbas may do.",
      " It keeps only session metadata, and shows MCP and skill names, never contents.",
      " It never copies conversations, secrets, or tokens. Titles come from each CLI.",
      "",
      "╭─ CLIs ───────────────────────────────────────────────────────────────────────╮",
      "│ ❯ [x] Claude Code                                                            │",
      "│   [x] Codex                                                                  │",
      "│   [ ] OpenCode  experimental  (not found)                                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Options ────────────────────────────────────────────────────────────────────╮",
      "│   [x] Read sessions                                                          │",
      "│   [ ] Read MCP servers                                                       │",
      "│   [ ] Read skills                                                            │",
      "│   [ ] Show running sessions                                                  │",
      "│   [ ] Show usage limits                                                      │",
      "│   [x] Sync on start                                                          │",
      "│   [x] Check for updates                                                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Lists your Claude Code sessions and runs claude --version at start.",
      " space toggle · ? details · enter save · ↑↓ jk move · q quit",
    ]);
  });

  it("draws the first start at 80 by 24 framed and without the art: the art goes before the panels, and the title line and the welcome block stay", () => {
    expect(draw({ height: 24 }).lines()).toEqual([
      " Set up Jarbas",
      " Welcome to Jarbas.",
      " Before you start, choose what Jarbas may do.",
      " It keeps only session metadata, and shows MCP and skill names, never contents.",
      " It never copies conversations, secrets, or tokens. Titles come from each CLI.",
      "",
      "╭─ CLIs ───────────────────────────────────────────────────────────────────────╮",
      "│ ❯ [x] Claude Code                                                            │",
      "│   [x] Codex                                                                  │",
      "│   [ ] OpenCode  experimental  (not found)                                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Options ────────────────────────────────────────────────────────────────────╮",
      "│   [x] Read sessions                                                          │",
      "│   [ ] Read MCP servers                                                       │",
      "│   [ ] Read skills                                                            │",
      "│   [ ] Show running sessions                                                  │",
      "│   [ ] Show usage limits                                                      │",
      "│   [x] Sync on start                                                          │",
      "│   [x] Check for updates                                                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "",
      " Lists your Claude Code sessions and runs claude --version at start.",
      " space toggle · ? details · enter save · ↑↓ jk move · q quit",
    ]);
  });

  it("draws the first start unframed, with the headings and the new mark, one line short of the panels (21), and one column short of them (39)", () => {
    expect(draw({ height: 21 }).lines()).toEqual([
      " Set up Jarbas",
      " Welcome to Jarbas.",
      " Before you start, choose what Jarbas may do.",
      " It keeps only session metadata, and shows MCP and skill names, never contents.",
      " It never copies conversations, secrets, or tokens. Titles come from each CLI.",
      "",
      " CLIs",
      " ❯ [x] Claude Code",
      "   [x] Codex",
      "   [ ] OpenCode  experimental  (not found)",
      "",
      " Options",
      "   [x] Read sessions",
      "   [ ] Read MCP servers",
      "   [ ] Read skills",
      "   [ ] Show running sessions",
      "   [ ] Show usage limits",
      "   [x] Sync on start",
      "   [x] Check for updates",
      " Lists your Claude Code sessions and runs claude --version at start.",
      " space toggle · ? details · enter save · ↑↓ jk move · q quit",
    ]);
    expect(draw({ height: 22 }).lines()[6]).toBe("╭─ CLIs ───────────────────────────────────────────────────────────────────────╮");
    expect(draw({ width: 39, height: 25 }).lines().filter((line) => /[╭│╰]/.test(line))).toEqual([]);
  });

  it("draws Settings, at 80 by 24, with the title, the CLIs, Options, and Backup panels, the one description line of the focused option directly above the hints, and the freed lines left empty", () => {
    expect(draw({ first: false }).lines()).toEqual([
      " Settings",
      "",
      "╭─ CLIs ───────────────────────────────────────────────────────────────────────╮",
      "│ ❯ [x] Claude Code                                                            │",
      "│   [x] Codex                                                                  │",
      "│   [ ] OpenCode  experimental  (not found)                                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Options ────────────────────────────────────────────────────────────────────╮",
      "│   [x] Read sessions                                                          │",
      "│   [ ] Read MCP servers                                                       │",
      "│   [ ] Read skills                                                            │",
      "│   [ ] Show running sessions                                                  │",
      "│   [ ] Show usage limits                                                      │",
      "│   [x] Sync on start                                                          │",
      "│   [x] Check for updates                                                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Backup ─────────────────────────────────────────────────────────────────────╮",
      "│   Create a backup ›                                                          │",
      "│   Restore from a backup ›                                                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "",
      " Lists your Claude Code sessions and runs claude --version at start.",
      " space toggle · ? details · enter save · ↑↓ jk move · esc back",
    ]);
  });

  it("draws Settings unframed, with the headings, the Backup part, and the new mark, one line short of the panels (21), and below 40 columns", () => {
    const unframed = [
      " Settings",
      "",
      " CLIs",
      " ❯ [x] Claude Code",
      "   [x] Codex",
      "   [ ] OpenCode  experimental  (not found)",
      "",
      " Options",
      "   [x] Read sessions",
      "   [ ] Read MCP servers",
      "   [ ] Read skills",
      "   [ ] Show running sessions",
      "   [ ] Show usage limits",
      "   [x] Sync on start",
      "   [x] Check for updates",
      "",
      " Backup",
      "   Create a backup ›",
      "   Restore from a backup ›",
    ];
    expect(draw({ first: false, height: 21 }).lines().slice(0, 19)).toEqual(unframed);
    expect(draw({ first: false, height: 24, width: 39 }).lines().slice(0, 19)).toEqual(unframed.map((line) => (line.includes("OpenCode") ? "   [ ] OpenCode  experimental  (not fo…" : line)));
    expect(draw({ first: false, height: 22 }).lines()[2]).toBe("╭─ CLIs ───────────────────────────────────────────────────────────────────────╮");
  });

  it("has the welcome block pinned, and no art, no welcome block, and the title Settings, when it is opened from Home", () => {
    expect(welcomeLines()).toEqual([
      "Welcome to Jarbas.",
      "Before you start, choose what Jarbas may do.",
      "It keeps only session metadata, and shows MCP and skill names, never contents.",
      "It never copies conversations, secrets, or tokens. Titles come from each CLI.",
    ]);
    const settings = draw({ first: false }).lines();
    expect(settings.slice(0, 4)).toEqual([" Settings", "", "╭─ CLIs ───────────────────────────────────────────────────────────────────────╮", "│ ❯ [x] Claude Code                                                            │"]);
    expect(settings.join("\n")).not.toContain("Welcome");
    expect(settings.join("\n")).not.toContain("█");
  });

  it("drops the art first when the height or the width is short, before the panels, the welcome block, and the description bar", () => {
    const noArt = (lines: string[]): boolean => !lines.join("\n").includes("█");
    const has = (lines: string[], text: string): boolean => lines.join("\n").includes(text);
    expect(draw({ height: 25 }).lines()[0]).toBe("   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀"); // 25 lines show everything, art included.
    const short = draw({ height: 24 }).lines(); // One line short of the art: the panels and the whole block stay.
    expect(noArt(short)).toBe(true);
    expect(short[0]).toBe(" Set up Jarbas");
    expect(has(short, "never contents.")).toBe(true);
    expect(has(short, "╭─ CLIs")).toBe(true);
    const narrow = draw({ width: artLineWidth("0.0.0") - 1 }).lines(); // One column less than the art header needs.
    expect(noArt(narrow)).toBe(true);
    expect(narrow[0]).toBe(" Set up Jarbas");
    expect(has(narrow, "Lists your Claude Code")).toBe(true);
    const small = draw({ height: 16 }).lines(); // The block, the blank line, and the title are gone: the bar and every option stay (`setup-layout.test.ts` has every height).
    expect(has(small, "Welcome")).toBe(false);
    expect(has(small, "Lists your Claude Code")).toBe(true);
    expect(small.filter((line) => /\[[x ]\]/.test(line))).toHaveLength(10);
  });

  it("is called Settings, with esc back in the hints, when it is opened from Home", () => {
    const lines = draw({ first: false }).lines();
    expect(lines[0]).toBe(" Settings");
    expect(lines.at(-1)).toBe(" space toggle · ? details · enter save · ↑↓ jk move · esc back");
  });

  it("shows `(not found)` on a CLI that is not installed, whatever its box says, and never on a feature", () => {
    const lines = draw({ initial: { clis: ["opencode"], features: [], syncOnStart: false, checkUpdates: false }, installed: new Set(), height: 25 }).lines();
    expect(lines.filter((line) => line.includes("(not found)"))).toEqual([
      "│ ❯ [ ] Claude Code  (not found)                                               │", "│   [ ] Codex  (not found)                                                     │", "│   [x] OpenCode  experimental  (not found)                                    │",
    ]);
    expect(lines.find((line) => line.includes("Read sessions"))).toBe("│   [ ] Read sessions                                                          │");
    expect(lines.find((line) => line.includes("Sync on start"))).toBe("│   [ ] Sync on start                                                          │");
    expect(lines.find((line) => line.includes("Check for updates"))).toBe("│   [ ] Check for updates                                                      │");
  });

  it("moves through both lists as one on the arrows, j and k, and the description follows the focus", async () => {
    const view = draw();
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(opt(view, "Codex")).toBe("❯ [x] Codex"); });
    expect(view.lines().at(-2)).toBe(" Lists Codex sessions. Starting Codex may update its own files in ~/.codex.");
    await press(view.stdin, "j", ARROW_DOWN, "j", "j", "j");
    await vi.waitFor(() => { expect(opt(view, "Show running sessions")).toBe("❯ [ ] Show running sessions"); });
    expect(view.lines().at(-2)).toBe(" Starts claude agents --json to mark the Claude Code sessions running now.");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(opt(view, "Show usage limits")).toBe("❯ [ ] Show usage limits"); });
    expect(view.lines().at(-2)).toBe(" Starts Claude Code and Codex to ask for your plan and usage limits.");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(opt(view, "Sync on start")).toBe("❯ [x] Sync on start"); });
    expect(view.lines().at(-2)).toBe(" Syncs your sessions every time Jarbas starts. Off: sync only when you press r.");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(opt(view, "Check for updates")).toBe("❯ [x] Check for updates"); }); // The last option: the next down clamps.
    expect(view.lines().at(-2)).toBe(" Asks the npm registry, at most once an hour, if a newer Jarbas is out.");
    await press(view.stdin, "j", "k");
    await vi.waitFor(() => { expect(opt(view, "Sync on start")).toBe("❯ [x] Sync on start"); });
  });

  it("checks and unchecks with space, a not-found CLI included, and Enter saves exactly what is checked, in the order of the screen", async () => {
    const view = draw();
    await press(view.stdin, " "); // Claude Code off.
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe("❯ [ ] Claude Code"); });
    await press(view.stdin, "j", "j", " "); // OpenCode, not found, on.
    await vi.waitFor(() => { expect(opt(view, "OpenCode")).toBe("❯ [x] OpenCode  experimental  (not found)"); });
    await press(view.stdin, "j", "j", " "); // Read MCP servers on.
    await vi.waitFor(() => { expect(opt(view, "Read MCP servers")).toBe("❯ [x] Read MCP servers"); });
    await press(view.stdin, "j", "j", "j", "j", " "); // Sync on start off (past Read skills, Show running sessions, and Show usage limits).
    await vi.waitFor(() => { expect(opt(view, "Sync on start")).toBe("❯ [ ] Sync on start"); });
    await press(view.stdin, "j", " "); // Check for updates off.
    await vi.waitFor(() => { expect(opt(view, "Check for updates")).toBe("❯ [ ] Check for updates"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onSave).toHaveBeenCalledWith({ clis: ["codex", "opencode"], features: ["sync", "mcp"], syncOnStart: false, checkUpdates: false });
  });

  it("toggles Sync on start with space on its own, also while Read sessions is unchecked, and no other box moves it", async () => {
    const view = draw({ first: false });
    await press(view.stdin, "j", "j", "j", " "); // Read sessions off.
    await vi.waitFor(() => { expect(opt(view, "Read sessions")).toBe("❯ [ ] Read sessions"); });
    expect(opt(view, "Sync on start")).toBe("  [x] Sync on start");
    await press(view.stdin, "j", "j", "j", "j", "j", " "); // Sync on start off, with Read sessions off.
    await vi.waitFor(() => { expect(opt(view, "Sync on start")).toBe("❯ [ ] Sync on start"); });
    expect(opt(view, "Read sessions")).toBe("  [ ] Read sessions");
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenLastCalledWith({ clis: ["claude-code", "codex"], features: [], syncOnStart: false, checkUpdates: true }); });
    await press(view.stdin, " "); // Back on.
    await vi.waitFor(() => { expect(opt(view, "Sync on start")).toBe("❯ [x] Sync on start"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenLastCalledWith({ clis: ["claude-code", "codex"], features: [], syncOnStart: true, checkUpdates: true }); });
  });

  it("saves the defaults it was given when nothing is changed, in the kitty Enter form too", async () => {
    const view = draw();
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledWith(DEFAULTS); });
    expect(view.onQuit).not.toHaveBeenCalled();
  });

  it("counts keys written in the same tick one by one: a move and a toggle right behind it act on the option the move reached", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code"); }); // It takes keys.
    view.stdin.write("j");
    view.stdin.write(" ");
    view.stdin.write(" ");
    view.stdin.write(" ");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onSave).toHaveBeenCalledWith({ clis: ["claude-code"], features: ["sync"], syncOnStart: true, checkUpdates: true }); // Codex toggled three times: off.
  });

  it("does nothing on Escape the first time (there is nowhere to go back to), leaves on Escape from Home's Settings, and quits on q only the first time", async () => {
    const first = draw();
    await press(first.stdin, ESCAPE, KITTY.escape, "q");
    await vi.waitFor(() => { expect(first.onQuit).toHaveBeenCalledOnce(); });
    expect(first.onLeave).not.toHaveBeenCalled();
    expect(first.onSave).not.toHaveBeenCalled();
    const settings = draw({ first: false });
    await press(settings.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(settings.onLeave).toHaveBeenCalledOnce(); });
    // From Home, `q` does nothing: the Enter after it is the positive marker (its save proves the `q` before it was handled), and nothing quit.
    await press(settings.stdin, "q", ENTER);
    await vi.waitFor(() => { expect(settings.onSave).toHaveBeenCalledOnce(); });
    expect(settings.onQuit).not.toHaveBeenCalled();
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
    expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code");
  });

  it("shows a failure text, in the place of the description, and keeps the checked boxes", () => {
    const lines = draw({ notice: "The setup could not be saved: the config file could not be used.", height: 25 }).lines();
    expect(lines.at(-2)).toBe(" The setup could not be saved: the config file could not be used.");
    expect(lines.join("\n")).not.toContain("Lists your Claude Code"); // The failure takes the description's line.
    expect(lines.find((line) => line.includes("Claude Code"))).toBe("│ ❯ [x] Claude Code                                                            │");
  });

  it("shows the failure on the hint row when the description bar does not fit, so a failed save is never silent", () => {
    const notice = "The setup could not be saved: the config file could not be used.";
    expect(draw({ notice, height: 9 }).lines().at(-1)).toBe(` ${notice}`);
    expect(draw({ notice, height: 16 }).lines().at(-1)).toContain("space toggle"); // The bar has room: the hints stay.
    expect(draw({ notice, height: 16 }).lines().at(-2)).toBe(` ${notice}`);
    expect(draw({ height: 9 }).lines().at(-1)).toContain("space toggle");
  });

  describe("at small sizes", () => {
    it.each([0, 1, 2, 3, 5, 6, 8, 9, 10, 12, 13, 14, 15, 18, 20, 21, 22, 23])("fills exactly %i lines, and every line fits the width, at 80, 40, 39, and 30 columns, with both panels or none", (height) => {
      for (const width of [80, 40, 39, 30]) {
        const lines = draw({ height, width }).lines();
        expect(lines, `${String(height)}x${String(width)}`).toHaveLength(Math.max(height, 1));
        for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
        const tops = lines.filter((line) => line.startsWith("╭"));
        expect([0, 2], `panels at ${String(height)}x${String(width)}`).toContain(tops.length);
        expect(lines.filter((line) => line.startsWith("╰")), `closed at ${String(height)}x${String(width)}`).toHaveLength(tops.length);
        if (width < 40) expect(tops).toHaveLength(0);
      }
    });

    it("drops the description bar, then the title and headings, before an option line: at 5 lines only the five options and the hints are left, and with fewer the window follows the focus", async () => {
      expect(draw({ height: 6 }).lines().slice(0, 5)).toEqual([" ❯ [x] Claude Code", "   [x] Codex", "   [ ] OpenCode  experimental  (not found)", "   [x] Read sessions", "   [ ] Read MCP servers"]);
      const view = draw({ height: 3 });
      expect(view.lines().slice(0, 2)).toEqual([" ❯ [x] Claude Code", "   [x] Codex"]);
      await press(view.stdin, "j", "j", "j");
      await vi.waitFor(() => { expect(view.lines().slice(0, 2)).toEqual(["   [ ] OpenCode  experimental  (not found)", " ❯ [x] Read sessions"]); });
    });
  });
});
