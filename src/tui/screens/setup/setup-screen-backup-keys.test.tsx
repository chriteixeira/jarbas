import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, ARROW_UP, ENTER, KITTY, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { DEFAULTS, createRow, draw, drawOnRestoreRow, opt, restoreRow } from "../../../../test/setup-screen-fixtures.js";
import { SetupScreen } from "./setup-screen.js";

afterEach(() => { cleanup(); });

describe("SetupScreen, the keys of the Backup part's rows", () => {
  it("moves from the last option onto Create, then Restore, and back up again, with the arrows and j and k, and the bar and hints follow", async () => {
    const view = draw({ first: false });
    await pressUntil(view.stdin, "j", () => { expect(opt(view, "Check for updates")).toBe("❯ [x] Check for updates"); });
    await press(view.stdin, ARROW_DOWN);
    await vi.waitFor(() => { expect(createRow(view)).toBe("❯ Create a backup ›"); });
    expect(restoreRow(view)).toBe("  Restore from a backup ›");
    await press(view.stdin, "j", ARROW_DOWN); // The last row: the selection stays.
    await vi.waitFor(() => { expect(restoreRow(view)).toBe("❯ Restore from a backup ›"); });
    expect(createRow(view)).toBe("  Create a backup ›");
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(createRow(view)).toBe("❯ Create a backup ›"); });
    await press(view.stdin, ARROW_UP);
    await vi.waitFor(() => { expect(opt(view, "Check for updates")).toBe("❯ [x] Check for updates"); });
    expect(createRow(view)).toBe("  Create a backup ›");
    expect(view.lines().at(-2)).toBe(" Asks the npm registry, at most once an hour, if a newer Jarbas is out.");
    expect(view.lines().at(-1)).toBe(" space toggle · ? details · enter save · ↑↓ jk move · esc back");
  });

  it("opens the Restore page on Enter on its row (the kitty form too) and saves nothing there", async () => {
    const view = await drawOnRestoreRow();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpenRestore).toHaveBeenCalledOnce(); });
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(view.onOpenRestore).toHaveBeenCalledTimes(2); });
    expect(view.onOpenCreate).not.toHaveBeenCalled();
    expect(view.onSave).not.toHaveBeenCalled();
    expect(view.onLeave).not.toHaveBeenCalled();
  });

  it("does nothing on Space on either row: no box changes, nothing opens, and Enter on an option then saves what was checked before", async () => {
    const view = await drawOnRestoreRow();
    await press(view.stdin, " ", " ", "k", " ", " ");
    await press(view.stdin, "k", ENTER); // Positive marker: the save after the Spaces shows they were handled.
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onSave).toHaveBeenCalledWith(DEFAULTS);
    expect(view.onOpenRestore).not.toHaveBeenCalled();
    expect(view.onOpenCreate).not.toHaveBeenCalled();
  });

  it("opens the Restore row's details on ?, which say what the Restore page does and name the commands that do the same", async () => {
    const view = await drawOnRestoreRow({ height: 40 });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().some((line) => /^╭─ Restore from a backup ─+╮$/.test(line))).toBe(true); });
    const text = view.lines().join("\n");
    expect(text).toContain("│ Restores the projects you pick from a file that jarbas backup create wrote.");
    expect(text).toContain("The same is available from the command line: jarbas backup list shows");
    expect(text).toContain("the projects of a backup, and jarbas backup restore puts them back.");
    await press(view.stdin, ENTER); // The popup takes every key: Enter opens nothing while it is open.
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" enter open · ? details · ↑↓ jk move · esc back"); });
    expect(view.onOpenRestore).not.toHaveBeenCalled();
  });

  it("draws nothing and takes no key while hidden (a backup page is shown), and keeps the boxes changed and the selection for the way back", async () => {
    const view = draw({ first: false });
    await press(view.stdin, " "); // Claude Code off, not saved.
    await vi.waitFor(() => { expect(opt(view, "Claude Code")).toBe("❯ [ ] Claude Code"); });
    await pressUntil(view.stdin, "j", () => { expect(restoreRow(view)).toBe("❯ Restore from a backup ›"); });
    const props = {
      initial: DEFAULTS, installed: new Set(["claude-code", "codex"] as const), first: false, height: 24, width: 80, version: "0.0.0", active: true,
      onSave: view.onSave, onLeave: view.onLeave, onOpenCreate: view.onOpenCreate, onOpenRestore: view.onOpenRestore, onQuit: view.onQuit,
    };
    view.rerender(<SetupScreen {...props} hidden />);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(""); });
    await press(view.stdin, "k", " ", ENTER, KITTY.escape);
    view.rerender(<SetupScreen {...props} />);
    await vi.waitFor(() => { expect(restoreRow(view)).toBe("❯ Restore from a backup ›"); });
    expect(opt(view, "Claude Code")).toBe("  [ ] Claude Code");
    expect(view.onSave).not.toHaveBeenCalled();
    expect(view.onOpenRestore).not.toHaveBeenCalled();
    expect(view.onOpenCreate).not.toHaveBeenCalled();
    expect(view.onLeave).not.toHaveBeenCalled();
    await press(view.stdin, "k", "k", ENTER); // It takes keys again: the save carries the box changed before.
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledWith({ ...DEFAULTS, clis: ["codex"] }); });
  });
});
