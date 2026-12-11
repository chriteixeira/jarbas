import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `home-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/home-screen-fixtures.js";
import type { HomeLimit } from "../../lib/limits.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const AMBER = `${ESC}[38;2;229;192;123m`;
const RED = `${ESC}[31m`;
const DIM = `${ESC}[2m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const plain = (view: { lines: () => string[] }): string[] => view.lines().map(strip);

const CLAUDE: HomeLimit = {
  provider: "claude-code", read: "10:05",
  windows: [{ label: "5h", percent: 42, level: "low", reset: "16:30" }, { label: "week", percent: 17, level: "low", reset: "12/12" }],
};
const CODEX: HomeLimit = { provider: "codex", read: "10:06", windows: [{ label: "5h", percent: 80, level: "high" }, { label: "week", percent: 95, level: "critical" }] };

describe("HomeScreen, the usage limit lines", () => {
  it("draws one line per CLI inside the Agents panel, under the CLI rows, at 80 by 24, with the rest of the page as before", () => {
    expect(plain(draw({ limits: [CLAUDE, CODEX] }))).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      "",
      "╭─ Agents ─────────────────────────────────────────────────────────────────────╮",
      "│   Agent                  Installed  Version         Sessions  Last used      │",
      "│   Claude                 yes        2.1.150               12  20/11/26 08:30 │",
      "│   Codex                  yes        not checked            3  18/11/26 10:00 │",
      "│   OpenCode experimental  not found                         0                 │",
      "│   Claude Code  5h 42% (resets 16:30) · week 17% (resets 12/12) · read 10:05  │",
      "│   Codex        5h 80% · week 95% · read 10:06                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Sync: finished at 10:05",
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│ ❯ 1 · Sessions (15)                                                          │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "",
      " Browse your catalog's sessions and open one in its native CLI.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it.each<[number, "low" | "high" | "critical", string]>([[79, "low", GREEN], [80, "high", AMBER], [94, "high", AMBER], [95, "critical", RED]])("draws %i%% in its level's colour (%s), with the percent written", (percent, level, colour) => {
    const limit: HomeLimit = { provider: "codex", windows: [{ label: "5h", percent, level }] };
    const line = draw({ limits: [limit] }).lines().find((candidate) => strip(candidate).includes("Codex  5h")) ?? "";
    expect(line).toContain(`${colour}${String(percent)}%`);
  });

  it("draws the read time dim and a failed refresh in red, after the numbers read before", () => {
    const failed: HomeLimit = { ...CODEX, failed: "11:40" };
    const line = draw({ limits: [failed] }).lines().find((candidate) => strip(candidate).includes("refresh failed")) ?? "";
    expect(strip(line)).toContain("Codex  5h 80% · week 95% · read 10:06 · refresh failed 11:40");
    expect(line).toContain(`${DIM}read 10:06`);
    expect(line).toContain(`${RED}refresh failed 11:40`);
  });

  it("draws no line and keeps the page as it was without them, when there are none", () => {
    expect(draw({ limits: [] }).lines()).toEqual(draw().lines());
  });

  it("drops the limit lines before any line of the CLI table as the height shrinks", () => {
    const at = (height: number): string[] => plain(draw({ limits: [CLAUDE, CODEX], height, width: 80 }));
    const hasLimit = (lines: string[]): boolean => lines.some((line) => line.includes("5h "));
    const tableRows = (lines: string[]): number => lines.filter((line) => /^│?\s+(Agent|Claude|Codex|OpenCode) /.test(line) && !line.includes("5h ")).length;
    expect(at(11).filter((line) => line.includes("5h "))).toHaveLength(2); // The whole table, both lines, no sync line yet.
    expect(at(10).filter((line) => line.includes("5h "))).toHaveLength(1);
    expect(hasLimit(at(9))).toBe(false);
    expect(tableRows(at(9))).toBe(4); // The header and the three rows are all still there.
    for (let height = 0; height <= 24; height += 1) {
      const lines = at(height);
      if (hasLimit(lines)) expect(tableRows(lines), `at ${String(height)}`).toBe(4);
    }
  });
});
