import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, ENTER, ESCAPE, KITTY, entry, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { areaLine, drawApp, drawSessions, here, listLive, onHome, onMcp, selectedRow } from "../../test/home-app-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];

describe("App, coming back to Home with Escape", () => {
  const ITEMS = (): ReturnType<typeof here>[] => [here("Alpha one"), here("Alpha two", { archived: true }), here("Alpha three"), entry({ title: "Alpha elsewhere", projectPath: "/work/api" })];

  it.each([["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("goes back to Home on %s, and the archived toggle, the scope, and the selection are as they were when the list is shown again", async (_name, back) => {
    const view = await drawSessions({ entries: ITEMS() });
    await press(view.stdin, "a", "s", ARROW_DOWN); // Archived shown, the whole machine, the selection on the second row.
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/archived shown.*2\/4/); });
    const before = view.frame();
    await pressUntil(view.stdin, back, () => { expect(onHome(view)).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    expect(view.frame()).toBe(before);
  });

  it("does not keep a search: Escape clears it first (and puts the selection on the first row), the next Escape goes Home, and the list comes back without it but with its archived toggle and scope", async () => {
    const view = await drawSessions({ entries: ITEMS() });
    await press(view.stdin, "a", "s", "/", "a", "l", "p", ENTER, ARROW_DOWN);
    await vi.waitFor(() => { expect(view.lines()[0]).toMatch(/search: alp.*archived shown.*2\/4/); });
    await press(view.stdin, ESCAPE); // The kept search is the narrower thing to cancel.
    await vi.waitFor(() => { expect(view.lines()[0]).not.toContain("search: alp"); });
    expect(onHome(view)).toBe(false);
    expect(selectedRow(view)).toContain("Alpha one"); // Clearing the search reset the selection.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    expect(view.lines()[0]).toMatch(/Sessions · all.*archived shown.*1\/4/);
    expect(view.lines()[0]).not.toContain("search");
  });

  it("keeps the list's selection when the user goes Home and comes back", async () => {
    const view = await drawSessions({ entries: TWO() });
    await listLive(view);
    expect(selectedRow(view)).toContain("Beta");
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await pressUntil(view.stdin, "1", () => { expect(onHome(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Beta");
  });

  it("keeps Home's selection: after the MCP servers area, Home is on MCP servers", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, ARROW_DOWN, ENTER);
    await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
    await view.mcpLive();
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(areaLine(view, "MCP servers")).toBe("❯ 2 · MCP servers");
  });

  it("closes the Open in menu on Escape and stays on the list: the menu is the narrower thing to cancel", async () => {
    const view = await drawSessions({ entries: TWO() });
    await press(view.stdin, "o");
    await vi.waitFor(() => { expect(view.frame()).toContain("Open in"); });
    view.rerender(view.tree); // The menu takes keys only once its effects ran.
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(view.frame()).not.toContain("Open in"); });
    expect(onHome(view)).toBe(false);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // And the next one goes Home.
  });
});
