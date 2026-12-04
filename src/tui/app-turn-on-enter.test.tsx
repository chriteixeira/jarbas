import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { SetupChoice } from "../config/setup.js";
import { ENTER, ESCAPE, cleanupUntilExit, press, pressUntil } from "../../test/tui-fixtures.js";
import { onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { HINTS, PAGES, blanks, openPrompt, pendingSave } from "../../test/turn-on-fixtures.js";
import { SETUP_TEXTS } from "./screens/setup/setup-items.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES)("App, the $name page with its feature switched off, on Enter", (page) => {
  it("saves once when Enter comes twice in the same tick, shows only ctrl+c quit while it saves, and ignores Escape meanwhile", async () => {
    const save = pendingSave();
    const view = await openPrompt(page, { saveSetup: save.saveSetup });
    view.stdin.write(ENTER);
    view.stdin.write(ENTER);
    view.stdin.write("\u001B[27u"); // The kitty Escape, so it is a same-tick key too.
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" ctrl+c quit"); });
    expect(save.saveSetup).toHaveBeenCalledExactlyOnceWith(page.turnedOn);
    expect(onHome(view)).toBe(false);
    expect(view.lines().slice(0, 5)).toEqual(page.prompt);
    save.done();
    await vi.waitFor(() => { expect(view.lines()).not.toContain(page.prompt[2]); });
    expect(save.saveSetup).toHaveBeenCalledOnce();
  });

  it("keeps the prompt when the save fails, with the fixed failure text and nothing of the error, and saves on a second try", async () => {
    let fail = true;
    const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => { if (fail) throw new Error("Config is locked: /Users/someone/.jarbas/config.json"); });
    const view = await openPrompt(page, { saveSetup });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()[5]).toBe(` ${SETUP_TEXTS.saveFailed}`); });
    expect(view.lines()).toEqual([...page.prompt, ` ${SETUP_TEXTS.saveFailed}`, ...blanks(17), HINTS]);
    expect(view.frames.filter((frame) => frame.includes("/Users/someone") || frame.includes("locked"))).toEqual([]);
    expect(view.reload).not.toHaveBeenCalled();
    fail = false;
    view.rerender(view.tree); // Takes keys again: the prompt is active once the failure shows.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines()).not.toContain(page.prompt[2]); });
    expect(saveSetup).toHaveBeenCalledTimes(2);
    expect(saveSetup).toHaveBeenLastCalledWith(page.turnedOn);
    expect(view.frame()).not.toContain("could not be saved");
  });

  it("opens Settings on Enter when no CLI is checked, and Escape there goes Home; nothing is saved", async () => {
    const view = await openPrompt({ ...page, off: { clis: [], features: ["sync", "mcp", "skills"] }, prompt: [page.prompt[0] ?? "", "", " No CLI is checked."] });
    expect(view.lines()).toEqual([page.prompt[0], "", " No CLI is checked.", ...blanks(20), " enter open Settings · esc home"]);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.saveSetup).not.toHaveBeenCalled();
  });
});
