import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ALT_Q, ARROW_DOWN, ARROW_UP, CTRL_A, CTRL_R, ENTER, PAGE_DOWN, PAGE_UP, press } from "../../../../test/tui-fixtures.js";
import { BUSY_KEYS, HOME, GLOBAL_VIEW, sessions, draw } from "../../../../test/session-list-fixtures.js";
import { SessionList } from "./session-list.js";

afterEach(() => { cleanup(); });

describe("SessionList navigation", () => {
  it("starts on the first row", () => {
    expect(draw().selected()).toContain("Session 01");
  });

  it("moves the selection down with the down arrow and with j", async () => {
    const view = draw();
    await press(view.stdin, ARROW_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 03");
      expect(view.frame()).toContain("3/3 ─╮");
    });
  });

  it("moves the selection up with the up arrow and with k", async () => {
    const view = draw();
    await press(view.stdin, "G", ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("keeps the selection on the last row when down is pressed there, and on the first when up is pressed there", async () => {
    const view = draw();
    await press(view.stdin, "j", "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 03");
    });
    await press(view.stdin, "g", "k", ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("counts every move key written in the same tick: j j from the second row ends on the fourth, then j k k ends on the third", async () => {
    const view = draw({ entries: sessions(6) });
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); }); // The list takes keys.
    for (const key of ["j", "j"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 04"); });
    for (const key of ["j", "k", "k"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 03"); });
  });

  it("jumps to the last row with G and to the first with g", async () => {
    const view = draw({ entries: sessions(20) });
    await press(view.stdin, "G");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 20");
      expect(view.frame()).toContain("20/20 ─╮");
    });
    await press(view.stdin, "g");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("moves a page at a time with PageDown and PageUp, stopping at the ends", async () => {
    const view = draw({ entries: sessions(12), height: 10 });
    await press(view.stdin, PAGE_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 05");
    });
    await press(view.stdin, PAGE_DOWN, PAGE_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 12");
    });
    await press(view.stdin, PAGE_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 08");
    });
    await press(view.stdin, PAGE_UP, PAGE_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
  });

  it("scrolls the window only when the selection leaves it", async () => {
    const view = draw({ entries: sessions(10), height: 10 });
    await press(view.stdin, "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 04");
      expect(view.lines()[3]).toContain("Session 01");
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.lines()[3]).toContain("Session 02");
      expect(view.selected()).toContain("Session 05");
    });
    await press(view.stdin, "k", "k", "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
      expect(view.lines()[3]).toContain("Session 02");
    });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
      expect(view.lines()[3]).toContain("Session 01");
    });
  });

  it("reacts to a new height and keeps the selection in view", async () => {
    const items = sessions(10);
    const view = draw({ entries: items, height: 10 });
    await press(view.stdin, "k");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 01");
    });
    await press(view.stdin, "j", "j", "j", "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 05");
    });
    view.rerender(<SessionList entries={items} scope={GLOBAL_VIEW} height={8} width={80} home={HOME} timeZone="UTC" status="" active onOpen={vi.fn()} onOpenMenu={vi.fn()} onOpenAndQuit={vi.fn()} onOpenNewTab={vi.fn()} onHome={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} />);
    await vi.waitFor(() => {
      expect(view.lines()).toHaveLength(8);
      expect(view.lines()[3]).toContain("Session 04");
      expect(view.lines()[4]).toMatch(/^│ > .*Session 05/);
    });
  });

  it("ignores Ctrl and Alt combinations in the list: Ctrl+R, Ctrl+A, Alt+q", async () => {
    const view = draw();
    await press(view.stdin, CTRL_R, CTRL_A, ALT_Q, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it("ignores keys that arrive as one multi-character string, such as a paste", async () => {
    const view = draw({ entries: sessions(5) });
    await press(view.stdin, "jj", "qq", "rr", "aa", "G\r", "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("Session 02"); });
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.onReload).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("archived shown");
  });

  it("ignores keys while inactive", async () => {
    const items = sessions(3);
    const view = draw({ entries: items, active: false });
    await press(view.stdin, "j", "q", ENTER);
    expect(view.frame()).toContain(BUSY_KEYS);
    // Active again, one j moves from the first row to the second only if the earlier j was ignored.
    view.rerender(<SessionList entries={items} scope={GLOBAL_VIEW} height={10} width={80} home={HOME} timeZone="UTC" status="" active onOpen={view.onOpen} onOpenMenu={view.onOpenMenu} onOpenAndQuit={view.onOpenAndQuit} onOpenNewTab={view.onOpenNewTab} onHome={view.onHome} onReload={view.onReload} onQuit={view.onQuit} />);
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Session 02");
    });
    expect(view.onQuit).not.toHaveBeenCalled();
    expect(view.onOpen).not.toHaveBeenCalled();
  });
});
