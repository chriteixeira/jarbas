import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, KITTY, press } from "../../../../test/tui-fixtures.js";
import { drawOnCreateRow } from "../../../../test/setup-screen-fixtures.js";
import { CREATE_ROW } from "./setup-items.js";

afterEach(() => { cleanup(); });

describe("SetupScreen, the Backup part's Create row", () => {
  it("draws, with the Create row selected at 80 by 24, its own description bar and the same keys", async () => {
    const view = await drawOnCreateRow();
    expect(view.lines().slice(16)).toEqual([
      "╭─ Backup ─────────────────────────────────────────────────────────────────────╮",
      "│ ❯ Create a backup ›                                                          │",
      "│   Restore from a backup ›                                                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "",
      ` ${CREATE_ROW.texts.short}`,
      " enter open · ? details · ↑↓ jk move · esc back",
    ]);
  });

  it("opens the Create page on Enter on its row (the kitty form too) and saves nothing there", async () => {
    const view = await drawOnCreateRow();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.onOpenCreate).toHaveBeenCalledOnce(); });
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(view.onOpenCreate).toHaveBeenCalledTimes(2); });
    expect(view.onOpenRestore).not.toHaveBeenCalled();
    expect(view.onSave).not.toHaveBeenCalled();
    expect(view.onLeave).not.toHaveBeenCalled();
  });

  it("opens the Create row's details on ?, which say what a backup holds, that a lost password cannot be recovered, and name the command", async () => {
    const view = await drawOnCreateRow({ height: 40 });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().some((line) => /^╭─ Create a backup ─+╮$/.test(line))).toBe(true); });
    const text = view.lines().join("\n");
    expect(text).toContain("│ Writes a new backup file: the session folders of the coding agent CLIs");
    expect(text).toContain("Jarbas's catalog and config");
    expect(text).toContain("Never credentials");
    expect(text).toContain("A lost password cannot be recovered");
    expect(text).toContain("The same is available from the command line: jarbas backup create.");
    await press(view.stdin, ENTER); // The popup takes every key: Enter opens nothing while it is open.
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" enter open · ? details · ↑↓ jk move · esc back"); });
    expect(view.onOpenCreate).not.toHaveBeenCalled();
  });
});
