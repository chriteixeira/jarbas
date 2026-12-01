import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, CTRL_C, ENTER, ESCAPE, KITTY, entry, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { draw, selectedRow, listLive, here, onInventory } from "../../test/inventory-app-fixtures.js";
import type { TuiData } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App inventory screen", () => {
  it("opens on i, shows one row per provider with the counts and the last use, and starts the checks once", async () => {
    const view = draw({}, [
      here("A", { provider: "claude-code", native: { updatedAt: "2026-11-17T10:00:00.000Z" } }),
      here("B", { provider: "claude-code", archived: true, native: { updatedAt: "2026-11-19T11:30:00.000Z" } }),
      here("C", { provider: "claude-code", missing: true, native: { updatedAt: "2026-12-01T00:00:00.000Z" } }),
      here("D", { provider: "codex", native: { updatedAt: "2026-11-18T09:00:00.000Z" } }),
    ]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    expect(view.lines()).toHaveLength(10);
    expect(view.lines()[0]).toMatch(/^╭─ Inventory ─+╮$/);
    expect(view.frame()).toMatch(/Claude\s+checking\s+2 {2}19\/11\/26 11:30/);
    expect(view.frame()).toMatch(/Codex\s+checking\s+1 {2}18\/11\/26 09:00/);
    expect(view.frame()).toMatch(/OpenCode\s+checking\s+0\s*│/);
    expect(view.lines().at(-1)).toBe(" i back · esc back · q quit");
    expect(view.frame()).not.toContain("Sessions ·");
    expect(view.inventory.probe).toHaveBeenCalledOnce();
  });

  it("fills each version in as its check ends", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "codex", installed: true });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Codex\s+yes\s+0\.167\.2/); });
    expect(view.frame()).toMatch(/Claude\s+checking/);
    view.inventory.emit(0, { provider: "claude-code", installed: true });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "unknown" } });
    view.inventory.emit(0, { provider: "opencode", installed: false });
    view.inventory.emit(0, { provider: "opencode", version: { state: "none" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+yes\s+unknown/); });
    expect(view.frame()).toMatch(/OpenCode\s+not found\s+0/);
    expect(view.lines().slice(0, 6).join("\n")).not.toContain("checking"); // The CLI block; the MCP block below still says `checking`.
  });

  it("shows `not checked` for a provider the probe did not check", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "claude-code", installed: true });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "not-checked" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+yes\s+not checked/); });
  });

  it.each([["i", "i"], ["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("goes back on %s to the list as it was: search, archived toggle, scope, and selection unchanged", async (_name, back) => {
    const items = [here("Alpha one"), here("Alpha two", { archived: true }), here("Alpha three"), entry({ title: "Alpha elsewhere", projectPath: "/work/api" })];
    const view = draw({}, items);
    // A kept search, the archived toggle on, the whole machine, and the selection moved down.
    await press(view.stdin, "/", "a", "l", "p", ENTER, "a", "s", ARROW_DOWN);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: alp.*archived shown.*2\/4/); });
    const before = view.frame();
    const selected = view.lines().find((line) => line.startsWith("│ > "));
    expect(selected).toBeDefined();

    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await view.live(); // The screen takes keys: the one write below counts, and it is the only one (`i` toggles).
    await press(view.stdin, back);
    await vi.waitFor(() => { expect(view.frame()).toBe(before); });
    expect(view.lines().find((line) => line.startsWith("│ > "))).toBe(selected);
  });

  it("goes back to the list in search mode as it was, when the search was never kept", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "/", "a");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/a_"); });
    // `i` is text while searching: it goes into the query, and the screen does not change.
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/ai_"); });
    expect(onInventory(view)).toBe(false);
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open while the Open in menu is open, and leaves the menu open", async () => {
    const view = draw({ height: 14 }, [here("Alpha")]);
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    // The menu takes keys once `j` has moved its selection off row 1 (repeating `j` is harmless).
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/> [2-6] /); });
    const row = Number(/> ([2-6]) /.exec(view.frame())?.[1]);
    // Now `i` and `j` in order: the `j` moving the menu one row further is the marker that the `i` before it was handled, and ignored.
    await press(view.stdin, "i", "j");
    await vi.waitFor(() => { expect(view.frame()).toContain(`> ${String(row + 1)} `); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).toContain("Open in");
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open for an i that arrives in the same tick as the o that opened the menu", async () => {
    const view = draw({ height: 14 }, [here("Alpha"), here("Beta")]);
    await listLive(view);
    // The list has not drawn the menu yet when the `i` comes, so it passes it on: the menu ref is what refuses it.
    view.stdin.write("o");
    view.stdin.write("i");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/> [2-6] /); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).toContain("Open in");
    expect(view.inventory.probe).not.toHaveBeenCalled();
  });

  it("does not open while the shell is busy", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const items = [here("Alpha"), here("Beta")];
    const view = draw({ reload }, items);
    await listLive(view); // The list takes keys (and is on Beta).
    // `r` and `i` in the same tick: the list still takes the `i` (it has not drawn the busy state yet), and the `working` guard is what refuses it.
    view.stdin.write("r");
    view.stdin.write("i");
    await vi.waitFor(() => { expect(view.frame()).toContain("Syncing..."); });
    await press(view.stdin, "i"); // And once more with the busy state drawn.
    finish({ entries: items, notices: [] });
    await vi.waitFor(() => { expect(view.frame()).toContain("Sync finished."); });
    // Once the shell is free the list takes keys again: `k` moving the selection back to Alpha proves the `i`s before it were ignored, not queued.
    await pressUntil(view.stdin, "k", () => { expect(selectedRow(view)).toContain("Alpha"); });
    expect(onInventory(view)).toBe(false);
    expect(view.inventory.probe).not.toHaveBeenCalled();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    expect(view.inventory.probe).toHaveBeenCalledOnce();
  });

  it("does not let the list's keys reach the list while the Inventory is open", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await view.live();
    await press(view.stdin, ENTER, "r", "o", "s", "a", "/", "j");
    expect(onInventory(view)).toBe(true);
    expect(view.frame()).not.toContain("Open in");
    // Escape is the marker that every key before it was handled. The list is as it was: first row selected, no search, nothing busy.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Alpha");
    expect(view.lines()[0]).not.toContain("search");
    expect(view.lines()[0]).not.toContain("archived shown");
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Open in");
  });

  it("does not let a key that arrives in the same tick as i reach the list", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    // One ordered write: the list has not drawn the Inventory yet when the keys after `i` come. Enter and `r` are callbacks; `a`, `j`, `s`, and `/` are the list's own keys.
    for (const key of ["i", ENTER, "r", "a", "j", "s", "/"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onInventory(view)).toBe(true); });
    // Escape is the marker that the keys before it were handled.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    expect(view.lines().at(-2)).not.toContain("Syncing");
    expect(view.lines().at(-2)).not.toContain("/");
    expect(view.lines()[0]).not.toContain("archived shown");
    expect(view.lines()[0]).toContain("~/project/mirante");
    expect(selectedRow(view)).toContain("Alpha");
    expect(view.open).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("quits on q and on Ctrl+C", async () => {
    for (const quit of ["q", CTRL_C]) {
      const view = draw({}, [here("Alpha")]);
      expect(view.running()).toBe(true);
      await press(view.stdin, "i");
      await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
      await view.live();
      await press(view.stdin, quit);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
    }
  });

  it("drops a result that arrives after the screen closed, and never lets it into a later screen", async () => {
    const view = draw({}, [here("Alpha"), here("Beta")]);
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onInventory(view)).toBe(false); });
    const first = selectedRow(view);
    view.inventory.emit(0, { provider: "codex", installed: true });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "9.9.9" } });
    // The selection moving is the marker that the app handled what came after the late result.
    await pressUntil(view.stdin, "j", () => { expect(selectedRow(view)).not.toBe(first); });
    expect(onInventory(view)).toBe(false);
    expect(view.frame()).not.toContain("9.9.9");

    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(2); });
    view.inventory.emit(0, { provider: "claude-code", version: { state: "version", version: "8.8.8" } });
    view.inventory.emit(1, { provider: "codex", version: { state: "version", version: "1.1.1" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("1.1.1"); });
    expect(view.frame()).not.toContain("9.9.9");
    expect(view.frame()).not.toContain("8.8.8");
    expect(view.frame()).toMatch(/Claude\s+checking/);
  });

  it("computes the inventory again every time the screen opens, starting from `checking`", async () => {
    const view = draw();
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("0.167.2"); });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(onInventory(view)).toBe(false); });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(2); });
    expect(view.frame()).not.toContain("0.167.2");
    expect(view.frame()).toMatch(/Codex\s+checking/);
  });

  it("shows i inventory in the list's key hints", () => {
    expect(draw({ width: 100 }, [here("Alpha")]).lines().at(-1)).toContain("i inventory");
  });

  it("holds at 80 columns and at small heights: every line fits and the height is used exactly", async () => {
    for (const height of [1, 2, 4, 6, 7, 12]) { // The boundaries; `inventory-layout.test.ts` covers the rest.
      const view = draw({ height }, [here("Alpha")]);
      await press(view.stdin, "i");
      await vi.waitFor(() => { expect(view.inventory.probe).toHaveBeenCalledOnce(); });
      await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("i back"); });
      expect(view.lines()).toHaveLength(height);
      for (const line of view.lines()) expect([...line].length).toBeLessThanOrEqual(80);
      cleanup();
    }
  });
});
