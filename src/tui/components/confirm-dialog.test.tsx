import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { BOUNDARY_HEIGHTS, ENTER, ESCAPE, KITTY, press, spinning } from "../../../test/tui-fixtures.js";
import { cellWidth } from "../../text.js";
import { ConfirmDialog } from "./confirm-dialog.js";
import type { ConfirmDialogProps } from "./confirm-dialog.js";

afterEach(() => { cleanup(); });

const LEFT = "\u001B[D";
const RIGHT = "\u001B[C";
const TAB = "\t";
const SHIFT_TAB = "\u001B[Z";
const blanks = (count: number): string[] => Array.from({ length: count }, () => "");

/** Three options with their own words, so the dialog is tested as the generic part it is: it knows no feature and no setup. */
const OPTIONS = [{ id: "first", label: "First", key: "f" }, { id: "second", label: "Second", key: "s" }, { id: "third", label: "Third" }];

function draw(props: Partial<ConfirmDialogProps> = {}) {
  const onChoose = vi.fn();
  const onBack = vi.fn();
  const view = render(
    <ConfirmDialog
      title="A page" heading="A heading" lines={["The first line of the explanation.", "The second one."]} question="Sure?" options={OPTIONS}
      height={24} width={80} active onChoose={onChoose} onBack={onBack} {...props}
    />,
  );
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, lines, onChoose, onBack };
}

/** Draws, and waits for the first frame, so the keys that follow are the dialog's. */
async function ready(props: Partial<ConfirmDialogProps> = {}) {
  const view = draw(props);
  await vi.waitFor(() => { expect(view.lines()[0]).toBe(" A page"); });
  return view;
}

describe("ConfirmDialog, drawing", () => {
  it("draws at 80 by 24 the page title, a blank line, the card (heading, the explanation, the question, the options), and the hints on the last line", () => {
    expect(draw().lines()).toEqual([
      " A page",
      "",
      " ╭──────────────────────────────────────────────────────────────────────╮",
      " │  A heading                                                           │",
      " │                                                                      │",
      " │  The first line of the explanation.                                  │",
      " │  The second one.                                                     │",
      " │                                                                      │",
      " │  Sure?                                                               │",
      " │                                                                      │",
      " │   ❯ First      Second      Third                                     │",
      " ╰──────────────────────────────────────────────────────────────────────╯",
      ...blanks(11),
      " ←→ choose · enter confirm · esc home",
    ]);
  });

  it("draws the failure notice inside the card, under the options", () => {
    const lines = draw({ notice: "It failed." }).lines();
    expect(lines.slice(10, 13)).toEqual([" │   ❯ First      Second      Third                                     │", " │  It failed.                                                          │", " ╰──────────────────────────────────────────────────────────────────────╯"]);
    expect(lines.at(-1)).toBe(" ←→ choose · enter confirm · esc home");
  });

  it("shows only ctrl+c quit while the shell is busy", () => {
    expect(draw({ active: false }).lines().at(-1)).toBe(" ctrl+c quit");
  });

  it("draws the progress, with the spinner, on the line above the hints while the shell waits, and the card as it was", () => {
    const plain = draw().lines();
    cleanup();
    const lines = draw({ active: false, progress: "Saving..." }).lines();
    expect(lines).toHaveLength(24);
    expect(lines.slice(0, -2)).toEqual(plain.slice(0, -2));
    expect(lines.at(-2)).toMatch(spinning("Saving..."));
    expect(lines.at(-1)).toBe(" ctrl+c quit");
  });

  it("gives the progress the notice's row at every boundary height: the page keeps its height, and the progress goes no sooner than a notice would", () => {
    for (const height of [...BOUNDARY_HEIGHTS, 12, 13, 14, 24]) {
      const withNotice = draw({ height, notice: "It failed." }).lines();
      cleanup();
      const lines = draw({ height, active: false, progress: "Saving..." }).lines();
      if (height === 0) expect(lines.join("")).toBe("");
      else {
        expect(lines, `height ${height}`).toHaveLength(height);
        expect(lines.some((line) => spinning("Saving...").test(line)), `height ${height}`).toBe(withNotice.some((line) => line.includes("It failed.")));
      }
      cleanup();
    }
  });

  it("draws the card narrower with the terminal, never wider than 72 columns, and every line fits", () => {
    for (const width of [120, 80, 60, 50, 40]) {
      const lines = draw({ width, height: 24 }).lines();
      const top = lines.find((line) => line.startsWith(" ╭")) ?? "";
      expect(cellWidth(top), `${width}`).toBe(Math.min(72, width - 2) + 1);
      for (const line of lines) expect(cellWidth(line), `${width}: ${line}`).toBeLessThanOrEqual(width);
      cleanup();
    }
  });

  it("drops the border below 40 columns and cuts the lines to the width, never wrapping one", () => {
    const lines = draw({ width: 30, height: 24 }).lines();
    expect(lines.some((line) => line.includes("╭") || line.includes("│"))).toBe(false);
    expect(lines.slice(0, 11)).toEqual([" A page", "", " A heading", "", " The first line of the explan…", " The second one.", "", " Sure?", "", "  ❯ First      Second      Th…", ""]);
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(30);
  });

  it("uses exactly the height at every boundary height, keeps the hint line last, and keeps the question and the options longer than the rest", () => {
    for (const height of [...BOUNDARY_HEIGHTS, 12, 13, 14, 24]) {
      const lines = draw({ height }).lines();
      if (height === 0) expect(lines.join("")).toBe("");
      else {
        expect(lines, `height ${height}`).toHaveLength(height);
        expect(lines.at(-1), `height ${height}`).toBe(" ←→ choose · enter confirm · esc home");
        if (height >= 3) expect(lines.join("\n"), `height ${height}`).toMatch(/Sure\?[\s\S]*❯ First/);
        if (height === 2) expect(lines[0]).toContain("Sure?");
      }
      cleanup();
    }
  });
});

describe("ConfirmDialog, keys", () => {
  it("starts on the option `initial` names, and Enter chooses it; the hint line gives Escape the word it is given", async () => {
    const view = await ready({ initial: 1, backLabel: "cancel" });
    expect(view.lines()[10]).toBe(" │     First    ❯ Second      Third                                     │");
    expect(view.lines().at(-1)).toBe(" ←→ choose · enter confirm · esc cancel");
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("second"); });
  });

  it("chooses the first option on Enter, as nothing was moved", async () => {
    const view = await ready();
    await press(view.stdin, ENTER);
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("first");
  });

  it.each([["Right", RIGHT], ["l", "l"], ["Tab", TAB]])("moves to the second option on %s, and Enter chooses it", async (_name, key) => {
    const view = await ready();
    await press(view.stdin, key);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("❯"))).toContain("❯ Second"); });
    await press(view.stdin, ENTER);
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("second");
  });

  it.each([["Left", LEFT], ["h", "h"], ["Shift+Tab", SHIFT_TAB]])("moves back with %s", async (_name, key) => {
    const view = await ready();
    await press(view.stdin, RIGHT, RIGHT);
    await vi.waitFor(() => { expect(view.lines().find((line) => line.includes("❯"))).toContain("❯ Third"); });
    await press(view.stdin, key, ENTER);
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("second");
  });

  it("stops at the ends on the arrows and h and l: they do not wrap", async () => {
    const view = await ready();
    await press(view.stdin, LEFT, "h", ENTER);
    expect(view.onChoose).toHaveBeenLastCalledWith("first");
    await press(view.stdin, RIGHT, "l", RIGHT, "l", ENTER);
    expect(view.onChoose).toHaveBeenLastCalledWith("third");
  });

  it("cycles on Tab, forward past the last option to the first, and Shift+Tab backward past the first to the last", async () => {
    const view = await ready();
    await press(view.stdin, TAB, TAB, TAB, ENTER);
    expect(view.onChoose).toHaveBeenLastCalledWith("first");
    await press(view.stdin, SHIFT_TAB, ENTER);
    expect(view.onChoose).toHaveBeenLastCalledWith("third");
  });

  it("chooses an option at once with its own key, wherever the selection is, and ignores a letter that is nobody's", async () => {
    const view = await ready();
    await press(view.stdin, "s");
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("second");
    await press(view.stdin, "x", "q", "t", "y", "n", " ");
    expect(view.onChoose).toHaveBeenCalledOnce();
    expect(view.onBack).not.toHaveBeenCalled();
    await press(view.stdin, "f");
    expect(view.onChoose).toHaveBeenLastCalledWith("first");
  });

  it("goes back on Escape, and on no other key", async () => {
    const view = await ready();
    await press(view.stdin, "q", "j", "k", "?", "/", " ");
    expect(view.onBack).not.toHaveBeenCalled();
    await press(view.stdin, ESCAPE);
    expect(view.onBack).toHaveBeenCalledOnce();
    expect(view.onChoose).not.toHaveBeenCalled();
  });

  it("chooses what the user chose when the keys arrive in one tick: Right then Enter is the second option, and then Left, Right, Right, Enter is the third", async () => {
    const view = await ready();
    view.stdin.write(RIGHT);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("second"); });
    for (const key of [LEFT, RIGHT, RIGHT, ENTER]) view.stdin.write(key); // From the second: first, second, third.
    await vi.waitFor(() => { expect(view.onChoose).toHaveBeenCalledTimes(2); });
    expect(view.onChoose).toHaveBeenLastCalledWith("third");
  });

  it("ignores Enter with Shift, Ctrl, or Alt, and Ctrl or Alt with a letter", async () => {
    const view = await ready();
    await press(view.stdin, "\u001B[13;2u", "\u001B[13;5u", "\u001B[13;3u", "\u0006", "\u001Bf", "\u001B[102;5u");
    expect(view.onChoose).not.toHaveBeenCalled();
    await press(view.stdin, ENTER); // The marker: it takes keys, so the keys above were ignored on purpose.
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("first");
  });

  it("ignores every key while the owner of the keys says blocked, and takes them again when it does not", async () => {
    let blocked = true;
    const view = await ready({ blocked: () => blocked });
    await press(view.stdin, ENTER, "f", RIGHT, KITTY.escape);
    expect(view.onChoose).not.toHaveBeenCalled();
    expect(view.onBack).not.toHaveBeenCalled();
    blocked = false;
    await press(view.stdin, ENTER);
    expect(view.onChoose).toHaveBeenCalledExactlyOnceWith("first");
  });

  it("ignores every key while the shell is busy, and takes them again when it is not", async () => {
    const onChoose = vi.fn();
    const onBack = vi.fn();
    const props = { title: "A page", heading: "H", lines: ["x"], question: "Sure?", options: OPTIONS, height: 24, width: 80, onChoose, onBack } as const;
    const view = render(<ConfirmDialog {...props} active={false} />);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("ctrl+c quit"); });
    await press(view.stdin, ENTER, "f", KITTY.escape);
    expect(onChoose).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    view.rerender(<ConfirmDialog {...props} active />);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("enter confirm"); });
    await press(view.stdin, ENTER);
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("first");
  });
});
