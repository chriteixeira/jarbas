import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { SetupChoice } from "../config/setup.js";
import { ENTER, KITTY, LEFT_ARROW, RIGHT_ARROW, cleanupUntilExit, spinning } from "../../test/tui-fixtures.js";
import { STATUS } from "./app.js";
import { onHome } from "../../test/home-app-fixtures.js";
import { PAGES, openPrompt, pendingSave, promptShown } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES)("App, the $name page with its feature switched off, on Yes", (page) => {
  it("saves once when Enter comes twice in the same tick, shows only ctrl+c quit and the spinner while it saves, and ignores Escape meanwhile", async () => {
    const save = pendingSave();
    const view = await openPrompt(page, { saveSetup: save.saveSetup });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    view.stdin.write(KITTY.escape); // A same-tick key too.
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" ctrl+c quit"); });
    expect(save.saveSetup).toHaveBeenCalledExactlyOnceWith(page.turnedOn);
    expect(onHome(view)).toBe(false);
    expect(view.lines().slice(0, -2)).toEqual(page.frame.slice(0, -2)); // The card is as it was: only the status line and the hint line changed.
    expect(view.lines().at(-2)).toMatch(spinning(STATUS.saving));
    save.done();
    await vi.waitFor(() => { expect(promptShown(page, view)).toBe(false); });
    expect(save.saveSetup).toHaveBeenCalledOnce();
  });

  it("saves once when y comes with Enter behind it in one tick, and once when Right, Left, and Enter do", async () => {
    for (const keys of [["y", ENTER], [RIGHT_ARROW, LEFT_ARROW, ENTER]]) {
      const save = pendingSave();
      const view = await openPrompt(page, { saveSetup: save.saveSetup });
      for (const key of keys) view.stdin.write(key);
      await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" ctrl+c quit"); });
      expect(save.saveSetup).toHaveBeenCalledExactlyOnceWith(page.turnedOn);
      cleanup();
    }
  });

  it("saves nothing when n comes with y behind it in one tick: Not now goes Home, and the y reaches no prompt", async () => {
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => undefined);
    const view = await openPrompt(page, { saveSetup });
    view.stdin.write("n");
    view.stdin.write("y");
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(saveSetup).not.toHaveBeenCalled();
  });
});
