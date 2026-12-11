import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, FIRST_START, KITTY, press, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, here, onHome, onSetup, setupLive } from "../../test/home-app-fixtures.js";
const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App, a key in the same tick as a switch to or from the Setup screen", () => {
  const SAVED = { setup: { clis: ["codex" as const], features: ["sync" as const] } };

  it("does not reach Home, nor the list, after the digit 4 on Home: an Enter right behind it opens no session and saves nothing", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup, entries: TWO() });
    await view.homeLive();
    view.stdin.write("4");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view); // The screen takes keys: the Enter before it was dropped.
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Sessions ·");
  });

  it("does not reach Setup, nor Home, after Escape on it: an Enter right behind it saves nothing and opens no area", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup, entries: TWO() });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    for (const key of [KITTY.escape, ENTER]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive(); // Home takes keys.
    expect(onHome(view)).toBe(true);
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
  });

  it("does not reach Setup, nor Home, after Enter on Settings: a second Enter and a digit behind it save once and open no session", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup, entries: TWO() });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view);
    for (const key of [ENTER, ENTER, "1"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); }); // The refresh ended: Home is free again.
    expect(saveSetup).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
    expect(onHome(view)).toBe(true);
  });

  it("does not reach Home after the first save: a double Enter saves once and opens no session", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...FIRST_START, saveSetup, entries: TWO() });
    await setupLive(view);
    for (const key of [ENTER, ENTER, "1"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
    expect(saveSetup).toHaveBeenCalledOnce();
    expect(view.open).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Sessions ·");
  });

  it("keeps a digit right behind the ? on Home from opening an area: the details are open, so the digit is theirs", async () => {
    const view = drawApp({ ...SAVED, entries: TWO() });
    await view.homeLive();
    view.stdin.write("?");
    view.stdin.write("1");
    await vi.waitFor(() => { expect(view.lines().some((line) => line.startsWith("╭─ Sessions"))).toBe(true); }); // The popup of Sessions.
    await press(view.stdin, "?"); // Written once: it is a toggle.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    expect(view.open).not.toHaveBeenCalled();
  });

  it("keeps an Escape right behind the ? inside Settings from leaving it: the Escape closes the details, and the key after it is Settings'", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ ...SAVED, saveSetup, entries: TWO() });
    await view.homeLive();
    await press(view.stdin, "4");
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view); // The focus is on Check for updates, the last option.
    for (const key of ["?", KITTY.escape, "k"]) view.stdin.write(key); // The kitty Escape: a lone legacy one is held back by Ink for 20 ms.
    // Only Settings with its details closed can move the focus up: with the details open `k` scrolls them, and had the Escape left the screen there would be no focus at all.
    await vi.waitFor(() => { expect(view.lines().find((line) => /^(?:│ | )❯ /.test(line))).toContain("Sync on start"); });
    expect(onSetup(view)).toBe(true);
    expect(onHome(view)).toBe(false);
    expect(saveSetup).not.toHaveBeenCalled();
  });
});
