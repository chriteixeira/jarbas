import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, FIRST_START, cleanupUntilExit, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { opt } from "../../test/setup-screen-fixtures.js";
import { enterRestore, fakeBackup, onRestore, onRestoreRow } from "../../test/restore-fixtures.js";
import { SETUP_TEXTS } from "./screens/setup/setup-items.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** The line of Settings' focused row, with the panel's border (or the page's indent) taken off. */
const focus = (view: { lines: () => string[] }): string => view.lines().find((line) => /^(?:│ | )❯ /.test(line)) ?? "";

describe("App, the Restore page reached from Settings", () => {
  it("opens from Settings' Restore row, Escape on its first step goes back to Settings on that row (not Home), and Escape there goes Home", async () => {
    const fake = fakeBackup();
    const view = drawApp({ backup: fake.backup });
    await view.homeLive();
    await enterRestore(view, view.tree);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onRestoreRow(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, "k"); // Positive marker: Settings takes keys, so the Escape that left the page did not also leave Settings.
    await vi.waitFor(() => { expect(focus(view)).toContain("Check for updates"); });
    expect(onHome(view)).toBe(false);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(fake.scan).not.toHaveBeenCalled();
  });

  it("keeps the boxes changed on Settings and not saved across a visit to the Restore page, and drops them when Settings is left with Escape", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ saveSetup });
    await view.homeLive();
    await enterArea(view, view.tree, "4");
    await pressUntil(view.stdin, "k", () => { expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code"); });
    await press(view.stdin, " "); // Claude Code off, not saved.
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe("❯ [ ] Claude Code"); });
    await pressUntil(view.stdin, "j", () => { expect(onRestoreRow(view)).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onRestore(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onRestoreRow(view)).toBe(true); });
    expect(opt(view, "Claude Code")).toBe("  [ ] Claude Code"); // Still off: the choice was kept for the way back.
    view.rerender(view.tree);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await enterArea(view, view.tree, "4");
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code"); }); // Escape left Settings without saving: the saved choice again.
    expect(saveSetup).not.toHaveBeenCalled();
  });

  it("cannot be reached before the first save: the first-start Setup screen has no Backup part, 5 does nothing, and no backup operation runs", async () => {
    const fake = fakeBackup();
    const view = drawApp({ ...FIRST_START, backup: fake.backup });
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await press(view.stdin, "5");
    await setupLive(view); // Positive marker: Setup took the keys after the 5, and the focus is on the last option.
    await press(view.stdin, "j", "j");
    await setupLive(view); // `j` clamped there: there is no row below it.
    expect(view.frames.some((frame) => frame.includes(SETUP_TEXTS.backup) || frame.includes(SETUP_TEXTS.restore))).toBe(false);
    expect(onRestore(view)).toBe(false);
    expect(fake.scan).not.toHaveBeenCalled();
    expect(fake.restore).not.toHaveBeenCalled();
    expect(fake.folderExists).not.toHaveBeenCalled();
    expect(fake.findFolders).not.toHaveBeenCalled();
    expect(fake.listFolders).not.toHaveBeenCalled();
  });

  it("shows no Backup part during or after the first save: the first-start screen goes Home in the same step as the choice is set", async () => {
    let finish = (): void => undefined;
    const saveSetup = vi.fn(() => new Promise<undefined>((resolve) => { finish = () => { resolve(undefined); }; }));
    const view = drawApp({ ...FIRST_START, saveSetup });
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(saveSetup).toHaveBeenCalledOnce(); });
    finish();
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(view.frames.some((frame) => frame.includes(SETUP_TEXTS.backup) || frame.includes(SETUP_TEXTS.restore))).toBe(false);
  });
});
