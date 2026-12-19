import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ALT_Q, ARROW_DOWN, ARROW_UP, CTRL_Q, ENTER, ESCAPE, KITTY, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { ROWS, SYNC, draw } from "../../../../test/home-screen-fixtures.js";
import { HomeScreen } from "./home-screen.js";

afterEach(() => { cleanup(); });

describe("HomeScreen, keys", () => {
  it("opens the selected area on Enter, in its legacy and its kitty form, starting with Sessions", async () => {
    const view = draw();
    await press(view.stdin, ENTER, KITTY.enter);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledTimes(2); });
    expect(view.onOpenArea.mock.calls).toEqual([["sessions"], ["sessions"]]);
  });

  it.each([["arrow down", ARROW_DOWN], ["j", "j"]])("moves the selection down on %s and opens that area, and up again on the other keys", async (_name, down) => {
    const view = draw();
    await press(view.stdin, down);
    await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^│ {3}1 · Sessions/); });
    expect(view.lines()[13]).toMatch(/^│ ❯ 2 · MCP servers/);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("mcp"); });
    await press(view.stdin, down, ARROW_UP, ARROW_UP);
    await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^│ ❯ 1 · Sessions/); });
    await press(view.stdin, "j", "k");
    await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^│ ❯ 1 · Sessions/); });
  });

  it("counts two moves written in the same tick as two, and Enter after them opens the area they reached", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(view.lines()[12]).toMatch(/^│ ❯ 1 · Sessions/); }); // Home takes keys.
    for (const key of ["j", "j", "j", "j", "j", "j"]) view.stdin.write(key); // The fifth and sixth are clamped: the last area stays selected.
    for (const key of ["k", "k", "k", "k"]) view.stdin.write(key);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
  });

  it("opens an area on its digit, and does nothing for a digit that is no area, a paste of digits, or zero", async () => {
    const view = draw();
    await press(view.stdin, "2", "6", "0", "12", "4", "3", "1");
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledTimes(4); });
    expect(view.onOpenArea.mock.calls).toEqual([["mcp"], ["settings"], ["skills"], ["sessions"]]);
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
    await vi.waitFor(() => { expect(view.lines()[13]).toMatch(/^│ ❯ 2 · MCP servers/); });
    const before = view.lines();
    const props = { rows: ROWS, sessionCount: 15, sync: SYNC, height: 24, width: 80, timeZone: "UTC", version: "0.0.0", active: true, onOpenArea: view.onOpenArea, onOpenAgent: view.onOpenAgent, onReload: view.onReload, onQuit: view.onQuit };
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

describe("HomeScreen, the agent rows", () => {
  /** The line of the Agents panel that holds `text`, or "". */
  const agentLine = (view: { lines: () => string[] }, text: string): string => view.lines().find((line) => line.includes(text) && /^(?:│ | )[❯ ] /.test(line)) ?? "";

  it("starts on Sessions: Up moves into the agents, from the last one to the first, and clamps there; Down comes back through the areas", async () => {
    const view = draw();
    await pressUntil(view.stdin, "j", () => { expect(view.lines()[13]).toMatch(/^│ ❯ 2 · MCP servers/); }); // Home takes keys.
    await press(view.stdin, "k", "k");
    await vi.waitFor(() => { expect(agentLine(view, "OpenCode")).toMatch(/^│ ❯ OpenCode experimental/); });
    expect(view.lines()[12]).toMatch(/^│ {3}1 · Sessions/);
    await press(view.stdin, ARROW_UP, "k", "k", "k");
    await vi.waitFor(() => { expect(agentLine(view, "Claude")).toMatch(/^│ ❯ Claude/); });
    expect(agentLine(view, "Codex")).toMatch(/^│ {3}Codex/);
    await press(view.stdin, "j", "j", ARROW_DOWN);
    await vi.waitFor(() => { expect(view.lines()[12]).toMatch(/^│ ❯ 1 · Sessions/); });
    expect(view.lines().filter((line) => line.includes("❯"))).toHaveLength(1);
  });

  it("draws, at 80 by 24, the selected agent row with the mark, its description in the bar, and the areas unmarked", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(agentLine(view, "OpenCode")).toMatch(/❯/); });
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(agentLine(view, "Codex")).toMatch(/❯/); });
    expect(view.lines()).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      "╭─ Agents ─────────────────────────────────────────────────────────────────────╮",
      "│   Agent                  Version               Sessions                      │",
      "│   Claude                 2.1.150                     12                      │",
      "│ ❯ Codex                  not checked                  3                      │",
      "│   OpenCode experimental  not found                    0                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Sync: finished at 10:05",
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│   1 · Sessions (15)                                                          │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "│   5 · Restore                                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "", "",
      " See how Codex is installed and what Jarbas knows about it.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it("opens the selected agent's overview on Enter, and an area again after moving back down", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(agentLine(view, "OpenCode")).toMatch(/❯/); });
    await press(view.stdin, ENTER, "k", ENTER, KITTY.enter);
    await vi.waitFor(() => { expect(view.onOpenAgent).toHaveBeenCalledTimes(3); });
    expect(view.onOpenAgent.mock.calls).toEqual([["opencode"], ["codex"], ["codex"]]);
    await press(view.stdin, "j", "j", ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
  });

  it("counts every move written in one tick across both panels, and Enter after them opens what they reached", async () => {
    const view = draw();
    await pressUntil(view.stdin, "j", () => { expect(view.lines()[13]).toMatch(/^│ ❯ 2 · MCP servers/); });
    for (const key of ["k", "k", "k", "k", "k", "k", "j"]) view.stdin.write(key); // The fifth and sixth `k` are clamped at Claude: `j` then reaches Codex.
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onOpenAgent).toHaveBeenCalledWith("codex"); });
    expect(view.onOpenArea).not.toHaveBeenCalled();
  });

  it("opens the areas on their digits with an agent selected, and Shift+Enter on an agent does nothing", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(agentLine(view, "OpenCode")).toMatch(/❯/); });
    await press(view.stdin, KITTY.shiftEnter, "3", "4");
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledTimes(2); });
    expect(view.onOpenArea.mock.calls).toEqual([["skills"], ["settings"]]);
    expect(view.onOpenAgent).not.toHaveBeenCalled();
  });

  it("describes the selected agent in the bar, and ? opens its details titled with its full name", async () => {
    const view = draw();
    await pressUntil(view.stdin, "k", () => { expect(view.lines().at(-2)).toBe(" See how OpenCode is installed and what Jarbas knows about it."); });
    await press(view.stdin, "k", "k");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(" See how Claude Code is installed and what Jarbas knows about it."); });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().some((line) => line.includes("Claude Code") && line.startsWith("╭"))).toBe(true); });
    expect(agentLine(view, "Claude")).toMatch(/^ ❯ Claude/); // The selected agent stays drawn above the popup (the panels went first to make room).
  });

  it("ignores Enter on an agent while the shell is busy or has taken the keys", async () => {
    let taken = false;
    const view = draw({ blocked: () => taken });
    await pressUntil(view.stdin, "k", () => { expect(agentLine(view, "OpenCode")).toMatch(/❯/); });
    taken = true;
    await press(view.stdin, ENTER);
    taken = false;
    await press(view.stdin, "q");
    await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
    expect(view.onOpenAgent).not.toHaveBeenCalled();
  });

  it("keeps the selection on the areas when the height leaves no agent row drawn, so Up never selects a row that is not there", async () => {
    const view = draw({ width: 30, height: 5 });
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" ❯ 1 · Sessions (15)"); });
    await press(view.stdin, "k", "k", ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
    expect(view.onOpenAgent).not.toHaveBeenCalled();
  });

  it("scrolls the Agents rows to the selected agent when only some of them fit", async () => {
    const view = draw({ width: 30, height: 7 });
    await vi.waitFor(() => { expect(view.lines()[0]).toBe("   Claude                   …"); });
    await pressUntil(view.stdin, "k", () => { expect(view.lines()[0]).toBe(" ❯ OpenCode experimental    …"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpenAgent).toHaveBeenCalledWith("opencode"); });
  });
});
