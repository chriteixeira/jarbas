import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { SetupChoice } from "../config/setup.js";
import { ENTER, ESCAPE, RIGHT_ARROW, cleanupUntilExit, press, pressUntil } from "../../test/tui-fixtures.js";
import { onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { PAGES, noCliFrame, openPrompt } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES)("App, the $name page when no CLI is checked", (page) => {
  const none = { ...page, off: { clis: [], features: ["sync", "mcp", "skills"] } satisfies SetupChoice, heading: "No CLI is checked" };

  it("shows the no-CLI question: the whole frame at 80 by 24", async () => {
    const view = await openPrompt(none);
    expect(view.lines()).toEqual(noCliFrame(page));
  });

  it("opens Settings on Enter or on y, and Escape there goes Home; nothing is saved", async () => {
    for (const key of [ENTER, "y"]) {
      const view = await openPrompt(none);
      await press(view.stdin, key);
      await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
      await setupLive(view);
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      expect(view.saveSetup).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("goes Home on Not now and opens nothing", async () => {
    const view = await openPrompt(none);
    await press(view.stdin, RIGHT_ARROW, ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(onSetup(view)).toBe(false);
    expect(view.saveSetup).not.toHaveBeenCalled();
  });
});
