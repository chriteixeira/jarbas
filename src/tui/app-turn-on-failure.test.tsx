import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { SetupChoice } from "../config/setup.js";
import { ENTER, cleanupUntilExit, press } from "../../test/tui-fixtures.js";
import { PAGES, openPrompt, promptShown, withFailure } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES)("App, the $name page with its feature switched off, when the save fails", (page) => {
  it("keeps the prompt when the save fails, with the fixed failure text in the card under the options and nothing of the error, and saves on a second try", async () => {
    let fail = true;
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => { if (fail) throw new Error("Config is locked: /Users/someone/.jarbas/config.json"); });
    const view = await openPrompt(page, { saveSetup });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("The setup could not be saved: the config file could not be used."); });
    expect(view.lines()).toEqual(withFailure(page.frame));
    expect(view.frames.filter((frame) => frame.includes("/Users/someone") || frame.includes("locked"))).toEqual([]);
    expect(view.reload).not.toHaveBeenCalled();
    fail = false;
    view.rerender(view.tree); // Takes keys again: the prompt is active once the failure shows.
    await press(view.stdin, "y");
    await vi.waitFor(() => { expect(promptShown(page, view)).toBe(false); });
    expect(saveSetup).toHaveBeenCalledTimes(2);
    expect(saveSetup).toHaveBeenLastCalledWith(page.turnedOn);
    expect(view.frame()).not.toContain("could not be saved");
  });
});
