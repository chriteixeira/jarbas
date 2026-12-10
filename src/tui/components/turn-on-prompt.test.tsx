import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { PAGE_FEATURES } from "../lib/turn-on.js";
import { ENTER, ESCAPE, LEFT_ARROW, RIGHT_ARROW, press } from "../../../test/tui-fixtures.js";
import { TurnOnPrompt } from "./turn-on-prompt.js";
import type { TurnOnPromptProps } from "./turn-on-prompt.js";
import { TURN_ON_TEXTS } from "./turn-on-texts.js";

afterEach(() => { cleanup(); });

/** A failure text as the shell passes it: the prompt draws whatever notice it is given. */
const FAILED = "The setup could not be saved: the config file could not be used.";
const HINTS = " ←→ choose · enter confirm · esc home";
const blanks = (count: number): string[] => Array.from({ length: count }, () => "");

function draw(props: Partial<TurnOnPromptProps> = {}) {
  const onConfirm = vi.fn();
  const onBack = vi.fn();
  const view = render(<TurnOnPrompt feature="mcp" kind="turn-on" height={24} width={80} active onConfirm={onConfirm} onBack={onBack} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, lines, onConfirm, onBack };
}

describe("TurnOnPrompt", () => {
  it("draws, at 80 by 24, the MCP servers page: its title, the card with the heading, two lines, the question, and Yes selected, and the hints on the last line", () => {
    expect(draw().lines()).toEqual([
      " MCP servers",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  Reading MCP servers is off                                          │",
      " │                                                                      │",
      " │  To see your servers, Jarbas needs to read the MCP config files      │",
      " │  of your checked CLIs. It keeps server names and types only.         │",
      " │                                                                      │",
      " │  Turn it on now?                                                     │",
      " │                                                                      │",
      " │   ❯ Yes      Not now                                                 │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blanks(11),
      HINTS,
    ]);
  });

  it("draws the Skills page the same way", () => {
    expect(draw({ feature: "skills" }).lines()).toEqual([
      " Skills",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  Reading skills is off                                               │",
      " │                                                                      │",
      " │  To see your skills, Jarbas needs to list the skill folders          │",
      " │  of your checked CLIs. It keeps skill names only.                    │",
      " │                                                                      │",
      " │  Turn it on now?                                                     │",
      " │                                                                      │",
      " │   ❯ Yes      Not now                                                 │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blanks(11),
      HINTS,
    ]);
  });

  it("draws the Sessions page with its three lines", () => {
    expect(draw({ feature: "sync" }).lines()).toEqual([
      " Sessions",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  Reading sessions is off                                             │",
      " │                                                                      │",
      " │  To see your sessions, Jarbas needs to ask your checked CLIs for     │",
      " │  their session lists. It keeps metadata only (titles included),      │",
      " │  never transcripts.                                                  │",
      " │                                                                      │",
      " │  Turn it on now?                                                     │",
      " │                                                                      │",
      " │   ❯ Yes      Not now                                                 │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blanks(10),
      HINTS,
    ]);
  });

  it("draws the no-CLI page with the same two options, where Yes opens Settings", () => {
    expect(draw({ kind: "no-cli" }).lines()).toEqual([
      " MCP servers",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  No CLI is checked                                                   │",
      " │                                                                      │",
      " │  Jarbas needs at least one CLI to show anything here.                │",
      " │                                                                      │",
      " │  Open Settings now?                                                  │",
      " │                                                                      │",
      " │   ❯ Yes      Not now                                                 │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blanks(12),
      HINTS,
    ]);
  });

  it("draws the no-CLI page under the title of every page", () => {
    for (const feature of PAGE_FEATURES) {
      expect(draw({ feature, kind: "no-cli" }).lines().slice(0, 4), feature).toEqual([` ${TURN_ON_TEXTS[feature].title}`, "", " ╭──────────────────────────────────────────────────────────────────────╮", " │  No CLI is checked                                                   │"]);
      cleanup();
    }
  });

  it("draws the failure notice in the card, under the options, in the fixed text, and the card grows by that line", () => {
    const lines = draw({ notice: FAILED }).lines();
    expect(lines.slice(10, 14)).toEqual([
      " │   ❯ Yes      Not now                                                 │",
      " │  The setup could not be saved: the config file could not be used.    │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      "",
    ]);
    expect(lines).toHaveLength(24);
    expect(lines.at(-1)).toBe(HINTS);
  });

  it("shows only ctrl+c quit while the shell is busy", () => {
    expect(draw({ active: false }).lines().at(-1)).toBe(" ctrl+c quit");
  });

  it("calls onConfirm on Enter and on y, and onBack on n and Escape, and on Enter after moving to Not now", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    await press(view.stdin, ENTER);
    expect(view.onConfirm).toHaveBeenCalledOnce();
    await press(view.stdin, "y");
    expect(view.onConfirm).toHaveBeenCalledTimes(2);
    expect(view.onBack).not.toHaveBeenCalled();
    await press(view.stdin, "n");
    expect(view.onBack).toHaveBeenCalledOnce();
    await press(view.stdin, ESCAPE);
    expect(view.onBack).toHaveBeenCalledTimes(2);
    await press(view.stdin, RIGHT_ARROW, ENTER);
    expect(view.onBack).toHaveBeenCalledTimes(3);
    await press(view.stdin, LEFT_ARROW, ENTER);
    expect(view.onConfirm).toHaveBeenCalledTimes(3);
  });

  it("calls nothing on any other key, q included", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    await press(view.stdin, ENTER); // The positive marker: the prompt takes keys, so the keys below are really handled.
    expect(view.onConfirm).toHaveBeenCalledOnce();
    await press(view.stdin, "q", "j", "k", " ", "r", "1", "2", "o", "s", "a", "/", "?", "Y", "N");
    expect(view.onConfirm).toHaveBeenCalledOnce();
    expect(view.onBack).not.toHaveBeenCalled();
  });

  it("chooses Not now when Right and Enter arrive in one tick, and Yes when Right, Left, and Enter do", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" MCP servers"); });
    view.stdin.write(RIGHT_ARROW);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onBack).toHaveBeenCalledOnce(); });
    expect(view.onConfirm).not.toHaveBeenCalled();
    for (const key of [LEFT_ARROW, ENTER]) view.stdin.write(key); // From Not now: back on Yes.
    await vi.waitFor(() => { expect(view.onConfirm).toHaveBeenCalledOnce(); });
    expect(view.onBack).toHaveBeenCalledOnce();
  });
});
