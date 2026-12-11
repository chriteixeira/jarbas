import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `home-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw, redraw } from "../../../../test/session-list-fixtures.js";
import { ENTER, press } from "../../../../test/tui-fixtures.js";
import { SPINNER_FRAMES } from "../../hooks/use-spinner.js";
import { limitLevel } from "../../lib/limits.js";
import type { HomeLimit } from "../../lib/limits.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const AMBER = `${ESC}[38;2;229;192;123m`;
const RED = `${ESC}[31m`;
const DIM = `${ESC}[2m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
/** The status line of the list as `draw` makes it (10 rows): the line above the key hints. */
const statusRow = (view: { lines: () => string[] }): string => view.lines().at(-2) ?? "";

const claude = (fiveHours: number): HomeLimit => ({
  provider: "claude-code", read: "10:05",
  windows: [{ label: "5h", percent: fiveHours, level: limitLevel(fiveHours), reset: "16:30" }, { label: "week", percent: 17, level: "low", reset: "12/12" }],
});
const CODEX: HomeLimit = { provider: "codex", read: "10:06", failed: "11:40", windows: [{ label: "week", percent: 96, level: "critical" }] };
const WARNING = "Claude Code 5h 85% (resets 16:30) · Codex week 96%";

describe("the Sessions list, the usage warning on the status line", () => {
  it("shows nothing below 80%: the frame is the one without limits", () => {
    expect(draw({ limits: [claude(79)] }).lines()).toEqual(draw().lines());
  });

  it.each<[number, string, string]>([[80, "amber", AMBER], [94, "amber", AMBER], [95, "red", RED], [100, "red", RED]])("draws %i%% in %s, with the percent written and the rest dim, in the status line's own row", (percent, _name, colour) => {
    const before = draw().lines();
    cleanup();
    const view = draw({ limits: [claude(percent)] });
    expect(strip(statusRow(view))).toBe(`Claude Code 5h ${String(percent)}% (resets 16:30)`);
    expect(statusRow(view)).toContain(`${colour}${String(percent)}%`);
    expect(statusRow(view)).toContain(`${DIM}Claude Code `);
    expect(view.lines()).toHaveLength(before.length);
    expect(view.lines().filter((_line, index) => index !== before.length - 2)).toEqual(before.filter((_line, index) => index !== before.length - 2));
  });

  it("joins the windows of several CLIs and never shows the read time or a failed refresh", () => {
    const row = strip(statusRow(draw({ limits: [claude(85), CODEX] })));
    expect(row).toBe(WARNING);
    expect(row).not.toMatch(/read|failed/);
  });

  it("drops the reset times first on a narrow screen, then cuts, never wrapping", () => {
    expect(strip(statusRow(draw({ limits: [claude(85), CODEX], width: 40 })))).toBe("Claude Code 5h 85% · Codex week 96%");
    const narrow = draw({ limits: [claude(85), CODEX], width: 30 });
    expect(strip(statusRow(narrow))).toBe("Claude Code 5h 85% · Codex we…");
    expect(narrow.lines()).toHaveLength(10);
  });

  it("gives way to a status and to what runs, and comes back when they are gone", () => {
    const limits = [claude(85), CODEX];
    const view = draw({ limits });
    expect(strip(statusRow(view))).toBe(WARNING);
    redraw(view, { limits, status: "Cancelled." });
    expect(strip(statusRow(view))).toBe("Cancelled.");
    redraw(view, { limits, progress: "Syncing...", active: false });
    expect(strip(statusRow(view))).toBe(` ${SPINNER_FRAMES[0]} Syncing...`);
    redraw(view, { limits });
    expect(strip(statusRow(view))).toBe(WARNING);
  });

  it("gives way to the typed search while searching, and comes back after it", async () => {
    const view = draw({ limits: [claude(85), CODEX] });
    await press(view.stdin, "/", "x");
    await vi.waitFor(() => { expect(strip(statusRow(view))).toBe("/x_"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(strip(statusRow(view))).toBe(WARNING); });
  });
});
