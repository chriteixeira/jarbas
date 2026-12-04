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
    for (const key of ["j", "j", "j", "j", "j"]) view.stdin.write(key); // The fourth and fifth are clamped: the last area stays selected.
    for (const key of ["k", "k", "k"]) view.stdin.write(key);
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
  });

  it("opens an area on its digit, and does nothing for a digit that is no area, a paste of digits, or zero", async () => {
    const view = draw();
    await press(view.stdin, "2", "5", "0", "12", "4", "3", "1");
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
