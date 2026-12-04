import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { FEATURES } from "../../config/setup.js";
import { BOUNDARY_HEIGHTS, ENTER, ESCAPE, KITTY, press } from "../../../test/tui-fixtures.js";
import { cellWidth } from "../../text.js";
import { TurnOnPrompt } from "./turn-on-prompt.js";
import type { TurnOnPromptProps } from "./turn-on-prompt.js";
import { NO_CLI_LINE, TURN_ON_TEXTS } from "./turn-on-texts.js";

afterEach(() => { cleanup(); });

function draw(props: Partial<TurnOnPromptProps> = {}) {
  const onConfirm = vi.fn();
  const onBack = vi.fn();
  const view = render(<TurnOnPrompt feature="mcp" kind="turn-on" height={24} width={80} active onConfirm={onConfirm} onBack={onBack} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, lines, onConfirm, onBack };
}

/** A failure text as the shell passes it: the prompt draws whatever notice it is given. */
const FAILED = "The setup could not be saved: the config file could not be used.";
const blanks = (count: number): string[] => Array.from({ length: count }, () => "");

describe("TurnOnPrompt", () => {
  it("draws, at 80 by 24, the MCP servers title, a blank line, the three lines, and the hints on the last line", () => {
    expect(draw().lines()).toEqual([
      " MCP servers",
      "",
      " Reading MCP servers is off.",
      " Turn it on? Jarbas reads the MCP config files of your checked CLIs:",
      " server names and types only.",
      ...blanks(18),
      " enter turn on · esc home",
    ]);
  });

  it("draws the Skills prompt the same way", () => {
    expect(draw({ feature: "skills" }).lines()).toEqual([
      " Skills",
      "",
      " Reading skills is off.",
      " Turn it on? Jarbas lists the skill folders of your checked CLIs:",
      " skill names only.",
      ...blanks(18),
      " enter turn on · esc home",
    ]);
  });

  it("draws the Sessions prompt the same way, with what is kept in the third line", () => {
    expect(draw({ feature: "sync" }).lines()).toEqual([
      " Sessions",
      "",
      " Syncing sessions is off.",
      " Turn it on? Jarbas asks your checked CLIs for their session lists",
      " and keeps session metadata only (titles included), never transcripts.",
      ...blanks(18),
      " enter turn on · esc home",
    ]);
  });

  it("draws the one line of the no-CLI page, and the hint that Enter opens Settings, under every title", () => {
    for (const feature of FEATURES) {
      expect(draw({ feature, kind: "no-cli" }).lines(), feature).toEqual([` ${TURN_ON_TEXTS[feature].title}`, "", ` ${NO_CLI_LINE}`, ...blanks(20), " enter open Settings · esc home"]);
      cleanup();
    }
  });

  it("shows only ctrl+c quit while the shell is busy", () => {
    expect(draw({ active: false }).lines().at(-1)).toBe(" ctrl+c quit");
  });

  it("draws the failure notice in the fixed text under the lines, above the hints", () => {
    const lines = draw({ notice: FAILED }).lines();
    expect(lines.slice(0, 7)).toEqual([" MCP servers", "", " Reading MCP servers is off.", " Turn it on? Jarbas reads the MCP config files of your checked CLIs:", " server names and types only.", ` ${FAILED}`, ""]);
    expect(lines.at(-1)).toBe(" enter turn on · esc home");
  });

  it("cuts every line to the width and never wraps one, at a narrow width, with the hint line last", () => {
    for (const width of [0, 1, 10, 20, 40, 79]) {
      const lines = draw({ width, height: 8, notice: FAILED }).lines();
      expect(lines, `width ${width}`).toHaveLength(8);
      for (const line of lines) expect(cellWidth(line), `width ${width}: ${line}`).toBeLessThanOrEqual(Math.max(width, 0));
      cleanup();
    }
    const narrow = draw({ width: 24, height: 8 }).lines();
    expect(narrow[2]).toBe(" Reading MCP servers is…");
    expect(narrow.at(-1)).toBe(" enter turn on");
  });

  it("uses exactly the height at every boundary height, and keeps the hint line last and the first line before everything but the hints", () => {
    for (const height of BOUNDARY_HEIGHTS) {
      const view = draw({ height });
      const lines = view.lines();
      if (height === 0) expect(lines.join("")).toBe("");
      else {
        expect(lines, `height ${height}`).toHaveLength(height);
        expect(lines.at(-1), `height ${height}`).toBe(" enter turn on · esc home");
        if (height >= 2) expect(lines, `height ${height}`).toContain(" Reading MCP servers is off.");
      }
      cleanup();
    }
  });

  it("at tiny heights keeps the notice before the title, so a failure is never silent", () => {
    expect(draw({ height: 3, notice: FAILED }).lines()).toEqual([" Reading MCP servers is off.", ` ${FAILED}`, " enter turn on · esc home"]);
    expect(draw({ height: 1, notice: FAILED }).lines()).toEqual([" enter turn on · esc home"]);
  });

  it("calls onConfirm on Enter and onBack on Escape, and nothing on any other key, q included", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    await press(view.stdin, ENTER); // The positive marker: the prompt takes keys, so the keys below are really handled.
    expect(view.onConfirm).toHaveBeenCalledOnce();
    await press(view.stdin, "q", "j", "k", " ", "y", "r", "1", "2", "o", "s", "a", "/", "?");
    expect(view.onConfirm).toHaveBeenCalledOnce();
    expect(view.onBack).not.toHaveBeenCalled();
    await press(view.stdin, ESCAPE);
    expect(view.onBack).toHaveBeenCalledOnce();
    expect(view.onConfirm).toHaveBeenCalledOnce();
  });

  it("ignores Enter with Shift, Ctrl, or Alt", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    await press(view.stdin, "\u001B[13;2u", "\u001B[13;5u", "\u001B[13;3u");
    expect(view.onConfirm).not.toHaveBeenCalled();
    await press(view.stdin, ENTER); // The marker: it takes keys, so the three above were ignored on purpose.
    expect(view.onConfirm).toHaveBeenCalledOnce();
  });

  it("ignores every key while the owner of the keys says blocked, and takes them again when it does not", async () => {
    let blocked = true;
    const view = draw({ blocked: () => blocked });
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    await press(view.stdin, ENTER, KITTY.escape);
    expect(view.onConfirm).not.toHaveBeenCalled();
    expect(view.onBack).not.toHaveBeenCalled();
    blocked = false;
    await press(view.stdin, ENTER);
    expect(view.onConfirm).toHaveBeenCalledOnce();
  });

  it("ignores every key while the shell is busy, and takes them again when it is not", async () => {
    const onConfirm = vi.fn();
    const onBack = vi.fn();
    const props = { feature: "mcp", kind: "turn-on", height: 24, width: 80, onConfirm, onBack } as const;
    const view = render(<TurnOnPrompt {...props} active={false} />);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("ctrl+c quit"); });
    await press(view.stdin, ENTER, KITTY.escape);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    view.rerender(<TurnOnPrompt {...props} active />);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("enter turn on"); });
    await press(view.stdin, ENTER);
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
