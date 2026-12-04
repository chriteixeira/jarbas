import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/home-screen-fixtures.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const CLAUDE = `${ESC}[38;2;217;119;87m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

describe("the framed Home page colours", () => {
  const lines = draw({ height: 24 }).lines();

  it("draws the Agents and Areas panels' borders and titles in the Jarbas green, the titles bold", () => {
    expect(lineWith(lines, "╭─ Agents")).toBe(`${GREEN}╭─ ${BOLD}Agents${ESC}[22m ${"─".repeat(69)}╮${ESC}[39m`);
    expect(lineWith(lines, "╭─ Areas")).toBe(`${GREEN}╭─ ${BOLD}Areas${ESC}[22m ${"─".repeat(70)}╮${ESC}[39m`);
    expect(lines.filter((line) => strip(line).startsWith("╰") && line.startsWith(GREEN))).toHaveLength(2);
    for (const text of ["Claude", "Codex", "2 MCP servers", "4 Settings"]) {
      const line = lineWith(lines, text);
      expect(line.startsWith(`${GREEN}│${ESC}[39m`), text).toBe(true);
      expect(line.endsWith(`${GREEN}│${ESC}[39m`), text).toBe(true);
    }
  });

  it("draws the Agents column header dim, with no bold and no cyan, and the rows with no mark and their agent colours", () => {
    const header = lineWith(lines, "Installed");
    expect(header).toContain(`${DIM}Agent                  Installed`);
    expect(header).not.toContain(`${ESC}[36m`);
    expect(header).not.toContain(BOLD);
    expect(lineWith(lines, "2.1.150")).toContain(`${CLAUDE}Claude  ${ESC}[39m`);
    expect(strip(lineWith(lines, "2.1.150")).startsWith("│ Claude")).toBe(true); // Not selectable: no mark, no inverse.
    expect(lineWith(lines, "2.1.150")).not.toContain(INVERSE);
  });

  it("marks the selected area with a green ❯ inside its inverse, and draws the count dim, the same as before", () => {
    const selected = lineWith(lines, "1 Sessions");
    expect(selected).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 1 Sessions${ESC}[27m`);
    expect(selected).toContain(`${DIM}15 sessions${ESC}[22m`);
    expect(strip(lineWith(lines, "2 MCP servers")).startsWith("│   2 MCP servers")).toBe(true);
  });

  it("draws the sync line dim, under the Agents panel and outside it, and the description dim above the hints", () => {
    const at = lines.findIndex((line) => strip(line) === " Sync: finished at 10:05");
    expect(lines[at]).toBe(`${DIM} Sync: finished at 10:05${ESC}[22m`);
    expect(strip(lines[at - 1] ?? "").startsWith("╰")).toBe(true);
    expect(strip(lines[at + 1] ?? "").startsWith("╭─ Areas")).toBe(true);
    expect(lines.at(-2)).toBe(`${DIM} Browse your catalog's sessions and open one in its native CLI.${ESC}[22m`);
  });
});

describe("the unframed Home page colours", () => {
  it("keeps the new mark and the dim header with no border, one line short of the panels and below 40 columns", () => {
    for (const lines of [draw({ height: 18 }).lines(), draw({ width: 39 }).lines()]) {
      expect(lines.map(strip).join("\n")).not.toMatch(/[╭│╰]/);
      expect(lineWith(lines, "Installed")).toContain(`${DIM} Agent`); // The indent is inside the dim run.
      expect(lineWith(lines, "Installed")).not.toContain(`${ESC}[36m`);
      expect(lineWith(lines, "1 Sessions")).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 1 Sessions`);
    }
  });
});
