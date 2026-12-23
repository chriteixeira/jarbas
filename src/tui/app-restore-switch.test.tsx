import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, KITTY, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, onSetup } from "../../test/home-app-fixtures.js";
import { enterRestore, onRestore, onRestoreRow } from "../../test/restore-fixtures.js";
import { RESTORE_TEXTS } from "./screens/areas/restore/restore-texts.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App, a key in the same tick as a switch between Settings and the Restore page", () => {
  const SAVED = { setup: { clis: ["codex" as const], features: ["sync" as const] } };

  it("does not reach the Restore page's field after Enter on Settings' Restore row: letters and an Enter right behind it type nothing and save nothing", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await pressUntil(view.stdin, "j", () => { expect(onRestoreRow(view)).toBe(true); });
    for (const key of [ENTER, "x", "q", ENTER]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
    view.rerender(view.tree);
    await pressUntil(view.stdin, "a", () => { expect(view.lines()[2]).toMatch(/^│ a+_ +│$/); }); // The field takes keys.
    expect(view.lines()[2]).not.toContain("x");
    expect(view.frame()).not.toContain(RESTORE_TEXTS.noFile); // The Enter never reached the field.
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.running()).toBe(true);
  });

  it("does not reach Settings after Escape on the Restore page: an Enter right behind it saves nothing and opens the page not again", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup });
    await view.homeLive();
    await enterRestore(view, view.tree);
    for (const key of [KITTY.escape, ENTER]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onRestoreRow(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, "k"); // Positive marker: Settings takes keys, and the Enter before it did nothing there.
    await vi.waitFor(() => { expect(view.lines().find((line) => /^(?:│ | )❯ /.test(line))).toContain("Check for updates"); });
    expect(onRestore(view)).toBe(false);
    expect(saveSetup).not.toHaveBeenCalled();
  });
});
