import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "ink-testing-library";
import { ESCAPE, cleanupUntilExit, press, pressUntil } from "../../test/tui-fixtures.js";
import { onHome } from "../../test/home-app-fixtures.js";
import { HINTS, PAGES, blanks, openPrompt } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES)("App, the $name page with its feature switched off", (page) => {
  it("shows the question in place of the page, at 80 by 24: the title, a blank line, the three lines, and the hints on the last line", async () => {
    const view = await openPrompt(page);
    expect(view.lines()).toEqual([...page.prompt, ...blanks(18), HINTS]);
    expect(view.saveSetup).not.toHaveBeenCalled();
  });

  it("goes back to Home on Escape and saves nothing", async () => {
    const view = await openPrompt(page);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.saveSetup).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("does nothing on q, or on any other key: the prompt stays and Escape still goes back", async () => {
    const view = await openPrompt(page);
    const before = view.frame();
    await press(view.stdin, "q", "j", "r", "o", "s", "a", "/", "?", " ");
    expect(view.frame()).toBe(before);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // Taking the Escape is the positive marker that the `q` did not quit.
    expect(view.running()).toBe(true);
    expect(view.saveSetup).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });
});
