import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, enterArea, press } from "../../test/tui-fixtures.js";
import { onHome } from "../../test/home-app-fixtures.js";
import { PAGES, openPrompt, promptShown } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); });

const MCP_PAGE = PAGES.find((page) => page.feature === "mcp");

describe("App, wiring between the shell and its hooks", () => {
  it("clears the failure of a turn-on save when the user leaves the page: coming back shows the prompt without it", async () => {
    if (MCP_PAGE === undefined) throw new Error("no MCP page");
    const saveSetup = vi.fn<() => Promise<void>>(async () => { throw new Error("Config is locked: /Users/someone/.jarbas/config.json"); });
    const view = await openPrompt(MCP_PAGE, { saveSetup });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("The setup could not be saved"); });
    view.rerender(view.tree); // The prompt takes keys again once the failure shows.
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await enterArea(view, view.tree, MCP_PAGE.key);
    await vi.waitFor(() => { expect(promptShown(MCP_PAGE, view)).toBe(true); }); // Positive marker: the prompt is back.
    expect(view.frame()).not.toContain("could not be saved");
    expect(saveSetup).toHaveBeenCalledOnce();
  });
});
