import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `home-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { pressUntil } from "../../../../test/tui-fixtures.js";
import { draw } from "../../../../test/home-screen-fixtures.js";
import type { HomeLimit } from "../../lib/limits.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const AMBER = `${ESC}[38;2;229;192;123m`;
const RED = `${ESC}[31m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const plain = (view: { lines: () => string[] }): string[] => view.lines().map(strip);
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

const CLAUDE: HomeLimit = { provider: "claude-code", windows: [{ label: "5h", percent: 42, level: "low", reset: "16:30" }, { label: "week", percent: 17, level: "low", reset: "12/12" }] };
const CODEX: HomeLimit = { provider: "codex", windows: [{ label: "5h", percent: 80, level: "high" }, { label: "week", percent: 95, level: "critical" }] };

describe("HomeScreen, the usage limit columns of the CLI table", () => {
  it("draws each CLI's limits in its own row of the Agents panel at 80 by 24, with no line of their own, and the rest of the page as before", () => {
    expect(plain(draw({ limits: [CLAUDE, CODEX] }))).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      "╭─ Agents ─────────────────────────────────────────────────────────────────────╮",
      "│   Agent                  Version        Sessions  5h            Week         │",
      "│   Claude                 2.1.150              12  42% (16:30)   17% (12/12)  │",
      "│   Codex                  not checked           3  80%           95%          │",
      "│   OpenCode experimental  not found             0                             │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Sync: finished at 10:05",
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│ ❯ 1 · Sessions (15)                                                          │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "│   5 · Restore                                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "", "",
      " Browse your catalog's sessions and open one in its native CLI.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it.each<[number, "low" | "high" | "critical", string]>([[79, "low", GREEN], [80, "high", AMBER], [94, "high", AMBER], [95, "critical", RED]])("draws %i%% in its level's colour (%s), with the percent written", (percent, level, colour) => {
    const limit: HomeLimit = { provider: "codex", windows: [{ label: "5h", percent, level }, { label: "week", percent, level }] };
    const line = lineWith(draw({ limits: [limit] }).lines(), "Codex ");
    expect(line.split(`${colour}${String(percent)}%`)).toHaveLength(3); // Both cells.
  });

  it("adds the resets from 78 columns, where every row fits them, and draws the shares alone below", () => {
    expect(strip(lineWith(draw({ limits: [CLAUDE, CODEX], width: 78 }).lines(), "Claude "))).toBe("│   Claude                 2.1.150            12  42% (16:30)   17% (12/12)  │");
    expect(strip(lineWith(draw({ limits: [CLAUDE, CODEX], width: 77 }).lines(), "Claude "))).toBe("│   Claude                 2.1.150                     12  42%   17%        │");
  });

  it("drops the limit columns on a narrow screen before Version is cut under its usable width, and never draws a line wider than the screen", () => {
    expect(strip(lineWith(draw({ limits: [CLAUDE, CODEX], width: 62 }).lines(), "Agent  "))).toBe("│   Agent                  Version      Sessions  5h    Week │"); // Version at its usable 11 cells.
    expect(strip(lineWith(draw({ limits: [CLAUDE, CODEX], width: 61 }).lines(), "Agent  "))).toBe("│   Agent                  Version               Sessions   │");
    for (const width of [0, 20, 39, 40, 61, 62, 77, 78, 80, 120]) {
      for (const line of plain(draw({ limits: [CLAUDE, { ...CODEX, failed: "11:40" }], width }))) expect(cellWidth(line), `${String(width)}: ${line}`).toBeLessThanOrEqual(width);
    }
  });

  it("draws a red ! after the Week cell of a CLI whose refresh failed, keeping its shares, and none once a refresh succeeds", async () => {
    const view = draw({ limits: [CLAUDE, { ...CODEX, failed: "11:40" }] });
    const failed = lineWith(view.lines(), "Codex ");
    expect(strip(failed)).toBe("│   Codex                  not checked         3  80%           95%          ! │");
    expect(failed).toContain(`${RED}!`);
    expect(strip(lineWith(view.lines(), "Claude "))).not.toContain("!");
    expect(plain(view).join("\n")).not.toMatch(/failed|11:40/);
    view.redraw({ limits: [CLAUDE, CODEX] });
    await vi.waitFor(() => { expect(strip(lineWith(view.lines(), "Codex "))).toBe("│   Codex                  not checked           3  80%           95%          │"); });
    expect(view.lines().join("\n")).not.toContain(`${RED}!`);
  });

  it("draws the selected row inverse with no colour on its shares or its mark, as the other colours of a selected row", async () => {
    const view = draw({ limits: [CLAUDE, { ...CODEX, failed: "11:40" }] });
    await pressUntil(view.stdin, "k", () => { expect(strip(lineWith(view.lines(), "OpenCode"))).toMatch(/^│ ❯ OpenCode/); });
    await pressUntil(view.stdin, "k", () => { expect(strip(lineWith(view.lines(), "Codex "))).toMatch(/^│ ❯ Codex/); });
    const selected = lineWith(view.lines(), "Codex ");
    expect(selected).toContain(INVERSE);
    for (const colour of [AMBER, RED]) expect(selected).not.toContain(colour);
    expect(strip(selected)).toContain("80%           95%          !");
  });

  it("draws no limit column, and the page as it was without limits, when there are none", () => {
    expect(draw({ limits: [] }).lines()).toEqual(draw().lines());
    expect(strip(lineWith(draw().lines(), "Agent  "))).toBe("│   Agent                  Version               Sessions                      │");
  });

  it("leaves the limit cells of a CLI with none empty: OpenCode, and a CLI not read yet", () => {
    const lines = plain(draw({ limits: [CODEX] }));
    expect(lineWith(lines, "OpenCode")).toMatch(/ not found +0 +│$/);
    expect(lineWith(lines, "Claude ")).toMatch(/ 2\.1\.150 +12 +│$/);
  });

  it("adds no line to the page: the whole table shows from the same height as without limits", () => {
    const tableRows = (lines: string[]): number => lines.filter((line) => /^ +(Agent|Claude|Codex|OpenCode) /.test(line)).length;
    for (const height of [9, 10, 11]) {
      expect(tableRows(plain(draw({ limits: [CLAUDE, CODEX], height }))), String(height)).toBe(tableRows(plain(draw({ height }))));
    }
    expect(tableRows(plain(draw({ limits: [CLAUDE, CODEX], height: 10 })))).toBe(4);
  });
});
