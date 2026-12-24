import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, KITTY, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, onSetup } from "../../test/home-app-fixtures.js";
import { enterCreate, fakeCreate, onCreate, onCreateRow } from "../../test/create-fixtures.js";
import { CREATE_TEXTS } from "./screens/areas/create/create-texts.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App, a key in the same tick as a switch between Settings and the Create page", () => {
  const SAVED = { setup: { clis: ["codex" as const], features: ["sync" as const] } };

  it("does not reach the Create page's field after Enter on Settings' Create row: letters and an Enter right behind it type nothing and check nothing", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const fake = fakeCreate();
    const view = drawApp({ ...SAVED, saveSetup, backupCreate: fake.backupCreate });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await pressUntil(view.stdin, "j", () => { expect(view.frame()).toMatch(/❯ Restore from a backup ›/); });
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    for (const key of [ENTER, "x", "q", ENTER]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onCreate(view)).toBe(true); });
    view.rerender(view.tree);
    await pressUntil(view.stdin, "a", () => { expect(view.lines()[2]).toMatch(/^│ ~\/jarbas-backup-2026-12-24\.jbka+_ +│$/); }); // The field takes keys.
    expect(view.lines()[2]).not.toContain("x");
    expect(view.frame()).not.toContain(CREATE_TEXTS.askPassword); // The Enter never reached the field.
    expect(fake.check).not.toHaveBeenCalled();
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.running()).toBe(true);
  });

  it("does not reach Settings after Escape on the Create page: an Enter right behind it saves nothing and opens the page not again", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup });
    await view.homeLive();
    await enterCreate(view, view.tree);
    for (const key of [KITTY.escape, ENTER]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onCreateRow(view)).toBe(true); });
    view.rerender(view.tree);
    await press(view.stdin, "k"); // Positive marker: Settings takes keys, and the Enter before it did nothing there.
    await vi.waitFor(() => { expect(view.lines().find((line) => /^(?:│ | )❯ /.test(line))).toContain("Check for updates"); });
    expect(onCreate(view)).toBe(false);
    expect(saveSetup).not.toHaveBeenCalled();
  });
});
