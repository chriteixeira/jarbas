import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `home-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw, redraw } from "../../../../test/session-list-fixtures.js";
import { ENTER, press } from "../../../../test/tui-fixtures.js";
import { SPINNER_FRAMES } from "../../hooks/use-spinner.js";
import { STATUS_MIN, limitLevel } from "../../lib/limits.js";
import { fit } from "../../../text.js";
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
const SHORT = "Claude Code 5h 85% · Codex week 96%"; // The same without the reset times.
const LONG_STATUS = "Sync finished. 12 sessions found, 3 added.";
const GAP = "  ";
/** The row of `left` at the start and `right` at the end of `width` cells. */
const shared = (left: string, right: string, width: number): string => `${left}${" ".repeat(width - left.length - right.length)}${right}`;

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

  it("shows beside a status and beside what runs, and alone again when they are gone", () => {
    const limits = [claude(85), CODEX];
    const view = draw({ limits });
    expect(strip(statusRow(view))).toBe(WARNING);
    redraw(view, { limits, status: "Cancelled." });
    expect(strip(statusRow(view))).toBe(shared("Cancelled.", WARNING, 80));
    redraw(view, { limits, progress: "Syncing...", active: false });
    expect(strip(statusRow(view))).toBe(shared(` ${SPINNER_FRAMES[0]} Syncing...`, WARNING, 80));
    redraw(view, { limits });
    expect(strip(statusRow(view))).toBe(WARNING);
  });

  it("keeps the colours when it shares the row: the status dim, the percent amber or red, the rest dim, and the row is still one line", () => {
    const before = draw({ status: "Cancelled." }).lines();
    cleanup();
    const view = draw({ limits: [claude(85), CODEX], status: "Cancelled." });
    expect(statusRow(view)).toContain(`${DIM}Cancelled.`);
    expect(statusRow(view)).toContain(`${AMBER}85%`);
    expect(statusRow(view)).toContain(`${RED}96%`);
    expect(statusRow(view)).toContain(`${DIM}Claude Code `);
    expect(view.lines()).toHaveLength(before.length);
    expect(view.lines().filter((_line, index) => index !== before.length - 2)).toEqual(before.filter((_line, index) => index !== before.length - 2));
  });

  it("cuts the status first when they do not fit together, ending in an ellipsis, and keeps the warning whole", () => {
    const view = draw({ limits: [claude(85), CODEX], status: LONG_STATUS, width: 70 });
    expect(strip(statusRow(view))).toBe(`${fit(LONG_STATUS, 18, false)}${GAP}${WARNING}`);
    expect(strip(statusRow(view))).toHaveLength(70);
    expect(strip(statusRow(view))).toContain("Sync finished. 12…");
  });

  it("drops the reset times before the status goes under its minimum, then drops the status when even that does not fit", () => {
    const limits = [claude(85), CODEX];
    const row = (width: number): string => strip(statusRow(draw({ limits, status: LONG_STATUS, width })));
    expect(row(64)).toBe(`${fit(LONG_STATUS, STATUS_MIN, false)}${GAP}${WARNING}`); // 12 cells left for the status: the minimum, the reset times stay.
    expect(row(63)).toBe(`${fit(LONG_STATUS, 26, false)}${GAP}${SHORT}`); // 11 would be left: the reset times go, the status gets their room.
    expect(row(49)).toBe(`${fit(LONG_STATUS, STATUS_MIN, false)}${GAP}${SHORT}`);
    expect(row(48)).toBe(SHORT); // The status is dropped, the warning is at the left as when it is alone.
    expect(row(30)).toBe("Claude Code 5h 85% · Codex we…");
  });

  it("shares the row the same way beside what runs", () => {
    const limits = [claude(85), CODEX];
    const progress = "Syncing your sessions, this may take a while...";
    const busy = ` ${SPINNER_FRAMES[0]} ${progress}`;
    const row = (width: number): string => strip(statusRow(draw({ limits, progress, active: false, width })));
    expect(row(70)).toBe(`${fit(busy, 18, false)}${GAP}${WARNING}`);
    expect(row(64)).toBe(`${fit(busy, STATUS_MIN, false)}${GAP}${WARNING}`);
    expect(row(63)).toBe(`${fit(busy, 26, false)}${GAP}${SHORT}`);
    expect(row(48)).toBe(fit(busy, 48, false)); // What runs is never dropped for the warning.
  });

  it("draws the frame it drew before when there is no warning, for a status and for what runs", () => {
    for (const props of [{ status: "Sync finished." }, { status: LONG_STATUS, width: 30 }, { progress: "Syncing...", active: false }, { progress: LONG_STATUS, active: false, width: 30 }]) {
      const plain = draw(props).lines();
      cleanup();
      expect(draw({ ...props, limits: [claude(79)] }).lines()).toEqual(plain);
      cleanup();
    }
  });

  it("gives way to the typed search while searching, status or not, and comes back after it", async () => {
    const view = draw({ limits: [claude(85), CODEX], status: "Cancelled." });
    await press(view.stdin, "/", "x");
    await vi.waitFor(() => { expect(strip(statusRow(view))).toBe("/x_"); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(strip(statusRow(view))).toBe(shared("Cancelled.", WARNING, 80)); });
  });
});
