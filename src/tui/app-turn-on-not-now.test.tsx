import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, LEFT_ARROW, RIGHT_ARROW, cleanupUntilExit, press } from "../../test/tui-fixtures.js";
import { onHome } from "../../test/home-app-fixtures.js";
import { PAGES, openPrompt } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** Waits until Home is the screen. */
const homeShown = (view: { frame: () => string }): Promise<void> => vi.waitFor(() => { expect(onHome(view)).toBe(true); });

describe.each(PAGES)("App, the $name page with its feature switched off, on Not now", (page) => {
  it("goes back to Home on Not now, chosen with n, or with Right and Enter, and saves nothing", async () => {
    for (const keys of [["n"], [RIGHT_ARROW, ENTER], ["l", ENTER]]) {
      const view = await openPrompt(page);
      await press(view.stdin, ...keys);
      await homeShown(view);
      expect(view.saveSetup).not.toHaveBeenCalled();
      expect(view.reload).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("moves the selection with the arrows and shows it: Not now is marked after Right, Yes again after Left", async () => {
    const view = await openPrompt(page);
    const options = (): string => view.lines().find((line) => line.includes("Not now")) ?? "";
    await press(view.stdin, RIGHT_ARROW);
    await vi.waitFor(() => { expect(options()).toContain("❯ Not now"); });
    await press(view.stdin, LEFT_ARROW);
    await vi.waitFor(() => { expect(options()).toContain("❯ Yes"); });
    expect(view.saveSetup).not.toHaveBeenCalled();
  });

  it("does not choose Yes when Right and Enter arrive in one tick: the Enter chooses what the Right selected, Not now, and nothing is saved", async () => {
    const view = await openPrompt(page);
    view.stdin.write(RIGHT_ARROW);
    view.stdin.write(ENTER);
    await homeShown(view);
    expect(view.saveSetup).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });
});
