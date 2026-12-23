import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, press, pressUntil } from "../../../../test/tui-fixtures.js";
import { draw, drawOnRestoreRow, opt } from "../../../../test/setup-screen-fixtures.js";
import { RESTORE_ROW } from "./setup-items.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

describe("SetupScreen, the Backup part of Settings", () => {
  it("draws, with the row selected at 80 by 24, its description bar and only the keys that work on it", async () => {
    const view = await drawOnRestoreRow();
    expect(view.lines().slice(16)).toEqual([
      "╭─ Backup ─────────────────────────────────────────────────────────────────────╮",
      "│ ❯ Restore from a backup... ›                                                 │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "",
      " Put back Claude Code projects from a backup file. Never replaces a file.",
      " enter open · ? details · ↑↓ jk move · esc back",
    ]);
    expect(opt(view, "Check for updates")).toBe("  [x] Check for updates");
  });

  it("is not there on the first start: no Backup part, the selection stops at Check for updates, and Enter there saves", async () => {
    const view = draw();
    expect(view.lines().join("\n")).not.toContain("Backup");
    expect(view.lines().join("\n")).not.toContain(RESTORE_ROW.label);
    for (const height of [21, 25, 40]) expect(draw({ height }).lines().join("\n"), String(height)).not.toContain("Restore");
    await pressUntil(view.stdin, "j", () => { expect(opt(view, "Check for updates")).toBe("❯ [x] Check for updates"); });
    await press(view.stdin, "j", "j", ENTER);
    await vi.waitFor(() => { expect(view.onSave).toHaveBeenCalledOnce(); });
    expect(view.onOpenRestore).not.toHaveBeenCalled();
    expect(view.lines().join("\n")).not.toContain("Restore");
  });

  it("cuts the row and the hints to a narrow width, and keeps the way in and the way back", async () => {
    const view = await drawOnRestoreRow({ width: 30 });
    expect(view.lines().find((line) => line.includes("Restore"))).toBe(" ❯ Restore from a backup... ›");
    expect(view.lines().at(-1)).toBe(" enter open · esc back");
    for (const line of view.lines()) expect(cellWidth(line)).toBeLessThanOrEqual(30);
    const tight = draw({ first: false, width: 20 });
    await pressUntil(tight.stdin, "j", () => { expect(tight.lines()).toContain(" ❯ Restore from a b…"); }); // The label is cut, never wrapped.
  });

  it("shows the row in the window that follows the selection when the terminal is too short for every row, with no heading", async () => {
    const view = draw({ first: false, height: 6 });
    expect(view.lines().join("\n")).not.toContain("Restore");
    await pressUntil(view.stdin, "j", () => { expect(view.lines()[4]).toBe(" ❯ Restore from a backup... ›"); });
    expect(view.lines().slice(0, 5)).toEqual([
      "   [ ] Show running sessions",
      "   [ ] Show usage limits",
      "   [x] Sync on start",
      "   [x] Check for updates",
      " ❯ Restore from a backup... ›",
    ]);
    expect(view.lines().at(-1)).toBe(" enter open · ? details · ↑↓ jk move · esc back");
    expect(view.lines().join("\n")).not.toContain("Backup");
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpenRestore).toHaveBeenCalledOnce(); });
  });

  it("fills exactly the height at every small size, each line within the width, with all three panels or none", () => {
    for (const height of [0, 1, 6, 12, 16, 17, 19, 20, 21, 24]) {
      for (const width of [80, 40, 39, 30]) {
        const lines = draw({ first: false, height, width }).lines();
        const at = `${String(height)}x${String(width)}`;
        expect(lines, at).toHaveLength(Math.max(height, 1));
        for (const line of lines) expect(cellWidth(line), at).toBeLessThanOrEqual(width);
        const tops = lines.filter((line) => line.startsWith("╭"));
        expect([0, 3], `panels at ${at}`).toContain(tops.length);
        expect(lines.filter((line) => line.startsWith("╰")), `closed at ${at}`).toHaveLength(tops.length);
        if (width < 40 || height < 21) expect(tops, at).toHaveLength(0);
      }
    }
  });
});
