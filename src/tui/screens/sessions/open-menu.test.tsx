import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { ARROW_DOWN, CTRL_C, ENTER, ESCAPE, KITTY, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { OpenMenu } from "./open-menu.js";
import type { OpenMenuProps } from "./open-menu.js";
import { JUMP_LABEL, withJump } from "./open-targets.js";
import type { OpenTarget } from "./open-targets.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const HERE: OpenTarget = { id: "here", label: "Here, return to Jarbas after", available: true };
const QUIT: OpenTarget = { id: "here-quit", label: "Here, quit Jarbas after", available: true };
/** A target that cannot be used. No such target exists yet: later slices add them. */
const OFF = { id: "here", label: "Somewhere else", available: false, reasonUnavailable: "needs iTerm2" } satisfies OpenTarget;

function draw(props: Partial<OpenMenuProps> = {}) {
  const callbacks = { onPick: vi.fn(), onClose: vi.fn() };
  const view = render(<OpenMenu targets={[HERE, QUIT]} rows={2} framed width={50} active {...callbacks} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  const selected = (): string => lines().find((line) => /^│ > /.test(line)) ?? "";
  return { ...view, ...callbacks, lines, selected };
}

describe("OpenMenu", () => {
  it("draws a titled rounded box with one numbered target per line and the first one selected", () => {
    expect(draw().lines()).toEqual([
      `╭─ Open in ${"─".repeat(38)}╮`,
      `│ > 1 Here, return to Jarbas after${" ".repeat(14)} │`,
      `│   2 Here, quit Jarbas after${" ".repeat(19)} │`,
      `╰${"─".repeat(48)}╯`,
    ]);
  });

  it("draws the content alone when not framed, no line wider than the width", () => {
    const view = draw({ framed: false, width: 30 });
    expect(view.lines()).toHaveLength(2);
    for (const line of view.lines()) expect(cellWidth(line)).toBeLessThanOrEqual(30);
    expect(view.lines()[0]).toContain("> 1 Here");
  });

  it("starts on the first target that can be used", () => {
    expect(draw({ targets: [OFF, HERE, QUIT] }).selected()).toContain("2 Here, return");
  });

  it("moves with the arrows, j, and k, and stays inside the list", async () => {
    const view = draw();
    await press(view.stdin, ARROW_DOWN);
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Here, quit"); });
    await press(view.stdin, "j", "k");
    await vi.waitFor(() => { expect(view.selected()).toContain("1 Here, return"); });
    await press(view.stdin, "k");
    expect(view.selected()).toContain("1 Here, return");
  });

  it("confirms the selected target on Enter", async () => {
    const view = draw();
    await press(view.stdin, "j", ENTER);
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledExactlyOnceWith(QUIT); });
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("counts keys written in the same tick: Enter right behind Down confirms the row Down reached", async () => {
    const view = draw();
    await pressUntil(view.stdin, "j", () => { expect(view.selected()).toContain("2 Here, quit"); }); // It takes keys (`j` and `k` clamp).
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toContain("1 Here, return"); });
    view.stdin.write(ARROW_DOWN);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledOnce(); });
    expect(view.onPick).toHaveBeenCalledWith(QUIT);
  });

  it.each([["Escape", ESCAPE], ["o", "o"], ["q", "q"]])("closes on %s and picks nothing", async (_name, key) => {
    const view = draw();
    await press(view.stdin, key);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
    expect(view.onPick).not.toHaveBeenCalled();
  });

  it("leaves Ctrl+C and other combinations to the shell", async () => {
    const view = draw();
    await press(view.stdin, CTRL_C, "\u0011", "\u001Bq");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Here, quit"); });
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.onPick).not.toHaveBeenCalled();
  });

  it("ignores several characters that arrive together", async () => {
    const view = draw();
    await press(view.stdin, "jj", "qq", "12");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Here, quit"); });
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.onPick).not.toHaveBeenCalled();
  });

  it("selects and confirms the target of a digit, and ignores digits with no target", async () => {
    const view = draw();
    // Enter after the digits is the positive marker: it confirms the first row, so none of the digits moved the selection (a digit past the last target would clamp to the last row).
    await press(view.stdin, "0", "3", "9", ENTER);
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledExactlyOnceWith(HERE); });
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenLastCalledWith(QUIT); });
    expect(view.onPick).toHaveBeenCalledTimes(2);
  });

  it("shows an unavailable target dim with its reason, lets it be selected, and never confirms it", async () => {
    const view = draw({ targets: [HERE, OFF], width: 60 });
    expect(view.lines()[2]).toContain("2 Somewhere else (needs iTerm2)");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Somewhere else (needs iTerm2)"); });
    await press(view.stdin, ENTER, "2");
    expect(view.onPick).not.toHaveBeenCalled();
    await press(view.stdin, "1");
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledExactlyOnceWith(HERE); });
  });

  it("ignores keys while the shell is busy", async () => {
    const view = draw({ active: false });
    await press(view.stdin, ENTER, "q", "2");
    expect(view.onPick).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("scrolls to keep the selected target visible when fewer lines fit than there are targets", async () => {
    const targets: OpenTarget[] = [HERE, QUIT, { ...HERE, label: "Third" }];
    const view = draw({ targets, rows: 2, framed: false, width: 40 });
    expect(view.lines()).toHaveLength(2);
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => {
      expect(view.lines()[0]).toContain("2 Here, quit");
      expect(view.lines()[1]).toContain("> 3 Third");
    });
  });

  it("draws nothing when no line is left for it", () => {
    expect(draw({ rows: 0, framed: false }).lines().join("").trim()).toBe("");
  });
});

describe("OpenMenu shortcuts", () => {
  const QUIT_KEYED: OpenTarget = { ...QUIT, shortcut: "ctrl+enter" };
  const TAB: OpenTarget = { id: "iterm-tab", label: "New iTerm2 tab", available: true, shortcut: "shift+enter" };

  it("shows a row's shortcut dim at the right end when there is room", () => {
    const view = draw({ targets: [HERE, QUIT_KEYED, TAB], rows: 3 });
    expect(view.lines()).toEqual([
      `╭─ Open in ${"─".repeat(38)}╮`,
      `│ > 1 Here, return to Jarbas after${" ".repeat(14)} │`,
      `│   2 Here, quit Jarbas after${" ".repeat(46 - 27 - 10)}ctrl+enter │`,
      `│   3 New iTerm2 tab${" ".repeat(46 - 18 - 11)}shift+enter │`,
      `╰${"─".repeat(48)}╯`,
    ]);
  });

  it("drops the shortcut, never the row text, when the row is too narrow for both", () => {
    // 27 columns of text, the two-space gap, and ten of shortcut need 39 inside: 43 with the frame.
    expect(draw({ targets: [QUIT_KEYED], rows: 1, width: 43 }).lines()[1]).toBe("│ > 1 Here, quit Jarbas after  ctrl+enter │");
    expect(draw({ targets: [QUIT_KEYED], rows: 1, width: 42 }).lines()[1]).toBe(`│ > 1 Here, quit Jarbas after${" ".repeat(11)} │`);
    for (const width of [10, 20, 30, 42]) {
      for (const line of draw({ targets: [QUIT_KEYED, TAB], rows: 2, width }).lines()) expect(cellWidth(line)).toBeLessThanOrEqual(width);
    }
  });

  it("keeps the shortcut on an unavailable or selected row too", () => {
    const view = draw({ targets: [{ ...TAB, available: false, reasonUnavailable: "not in iTerm2" }, QUIT_KEYED], rows: 2, width: 60 });
    expect(view.lines()[1]).toMatch(/^│ {3}1 New iTerm2 tab \(not in iTerm2\) +shift\+enter │$/);
    expect(view.lines()[2]).toMatch(/^│ > 2 Here, quit Jarbas after +ctrl\+enter │$/);
  });

  it("ignores Ctrl+Enter and Shift+Enter: they are the list's keys, not a confirmation", async () => {
    const view = draw({ targets: [HERE, QUIT_KEYED], rows: 2 });
    await press(view.stdin, KITTY.ctrlEnter, KITTY.shiftEnter, KITTY.ctrlShiftEnter, KITTY.altEnter, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Here, quit"); });
    expect(view.onPick).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
  });

  it("still confirms on Enter sent in the kitty form, and closes on the kitty Escape", async () => {
    const view = draw();
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledExactlyOnceWith(HERE); });
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
  });

  it("ignores the kitty forms of Ctrl+R and Alt+q", async () => {
    const view = draw();
    await press(view.stdin, KITTY.ctrlR, KITTY.altQ, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("2 Here, quit"); });
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.onPick).not.toHaveBeenCalled();
  });
});

describe("OpenMenu with the jump row", () => {
  const targets = withJump([HERE, QUIT]);

  it("draws the jump row first with the usual selection mark, selected when the menu opens, the usual rows renumbered after it", () => {
    expect(draw({ targets, rows: 3 }).lines()).toEqual([
      `╭─ Open in ${"─".repeat(38)}╮`,
      `│ > 1 ${JUMP_LABEL}${" ".repeat(46 - 4 - JUMP_LABEL.length)} │`,
      `│   2 Here, return to Jarbas after${" ".repeat(14)} │`,
      `│   3 Here, quit Jarbas after${" ".repeat(19)} │`,
      `╰${"─".repeat(48)}╯`,
    ]);
  });

  it("confirms the jump row on Enter and on its digit, as an item that is not an open target", async () => {
    const view = draw({ targets, rows: 3 });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledExactlyOnceWith(targets[0]); });
    await press(view.stdin, "j", "1");
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenCalledTimes(2); });
    expect(view.onPick).toHaveBeenLastCalledWith(targets[0]);
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(view.onPick).toHaveBeenLastCalledWith(HERE); });
  });

  it("is the first row to scroll back to, and no line is wider than the width", async () => {
    const view = draw({ targets, rows: 2, framed: false, width: 30 });
    for (const line of view.lines()) expect(cellWidth(line)).toBeLessThanOrEqual(30);
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(view.lines()[1]).toContain("> 3 Here, quit"); });
    await press(view.stdin, "k", "k");
    await vi.waitFor(() => { expect(view.lines()[0]).toContain("> 1 Session already"); });
  });
});
