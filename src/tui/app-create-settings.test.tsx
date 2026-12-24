import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, FIRST_START, cleanupUntilExit, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
import { opt } from "../../test/setup-screen-fixtures.js";
import { SUGGESTED, acceptFile, enterCreate, fakeCreate, onCreate, onCreateRow, secretShown, typeFirst } from "../../test/create-fixtures.js";
import { SETUP_TEXTS } from "./screens/setup/setup-items.js";
import { CREATE_TEXTS } from "./screens/areas/create/create-texts.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** The line of Settings' focused row, with the panel's border (or the page's indent) taken off. */
const focus = (view: { lines: () => string[] }): string => view.lines().find((line) => /^(?:│ | )❯ /.test(line)) ?? "";

/** The whole app on Home over `fake`, then through Settings' Create row onto the Create page, ready for keys. */
async function drawCreatePage(fake = fakeCreate()) {
  const view = drawApp({ backupCreate: fake.backupCreate });
  await view.homeLive();
  await enterCreate(view, view.tree);
  return { ...view, ...fake, settle: (): void => { view.rerender(view.tree); } };
}

describe("App, the Create page and what Settings keeps", () => {
  it("forgets the passwords when the page is left: Enter on the Create row opens it again on the name for today and an empty password", async () => {
    const view = await drawCreatePage();
    await acceptFile(view);
    await typeFirst(view);
    for (let step = 0; step < 3; step += 1) {
      await press(view.stdin, ESCAPE); // Once a frame: the second password, the first, then the file (a fourth would leave Settings too).
      await vi.waitFor(() => { expect(view.frame()).toContain([CREATE_TEXTS.askPassword, CREATE_TEXTS.askFile, SETUP_TEXTS.create][step]); });
      view.settle();
    }
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onCreate(view)).toBe(true); });
    expect(view.frame()).toContain(`${SUGGESTED}_`);
    view.settle();
    await acceptFile(view);
    expect(view.lines()[2]).toBe("│ _                                                                            │");
    expect(secretShown(view)).toBe(false);
  });

  it("keeps the boxes changed on Settings and not saved across a visit to the Create page", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ saveSetup });
    await view.homeLive();
    await enterArea(view, view.tree, "4");
    await pressUntil(view.stdin, "k", () => { expect(opt(view, "Claude Code")).toBe("❯ [x] Claude Code"); });
    await press(view.stdin, " "); // Claude Code off, not saved.
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe("❯ [ ] Claude Code"); });
    await pressUntil(view.stdin, "j", () => { expect(focus(view)).toContain("Restore from a backup"); });
    await press(view.stdin, "k", ENTER);
    await vi.waitFor(() => { expect(onCreate(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    expect(opt(view, "Claude Code")).toBe("  [ ] Claude Code"); // Still off: the choice was kept for the way back.
    expect(saveSetup).not.toHaveBeenCalled();
  });

  it("cannot be reached before the first save: the first-start Setup screen has no Create row, and no backup operation runs", async () => {
    const fake = fakeCreate();
    const view = drawApp({ ...FIRST_START, backupCreate: fake.backupCreate });
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    await press(view.stdin, "j", "j", ENTER); // `j` clamps on the last option: Enter there saves.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(view.frames.some((frame) => frame.includes(SETUP_TEXTS.create))).toBe(false);
    expect(fake.check).not.toHaveBeenCalled();
    expect(fake.create).not.toHaveBeenCalled();
  });
});
