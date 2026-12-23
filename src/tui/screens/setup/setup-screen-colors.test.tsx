import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/setup-screen-fixtures.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const YELLOW = `${ESC}[33m`;
const MAGENTA = `${ESC}[35m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

describe("the framed Settings page colours", () => {
  const lines = draw({ first: false }).lines();

  it("draws the CLIs, Options, and Backup panels' borders and titles in the Jarbas green, the titles bold, and the page title bold in no colour", () => {
    expect(lineWith(lines, "╭─ CLIs")).toBe(`${GREEN}╭─ ${BOLD}CLIs${ESC}[22m ${"─".repeat(71)}╮${ESC}[39m`);
    expect(lineWith(lines, "╭─ Options")).toBe(`${GREEN}╭─ ${BOLD}Options${ESC}[22m ${"─".repeat(68)}╮${ESC}[39m`);
    expect(lineWith(lines, "╭─ Backup")).toBe(`${GREEN}╭─ ${BOLD}Backup${ESC}[22m ${"─".repeat(69)}╮${ESC}[39m`);
    expect(lines.filter((line) => strip(line).startsWith("╰") && line.startsWith(GREEN))).toHaveLength(3);
    expect(lines[0]).toBe(`${BOLD} Settings${ESC}[22m`);
  });

  it("draws a checked box whole in the green, an unchecked box plain, and the selected row's ❯ in the green with its label bold", () => {
    expect(lineWith(lines, "Claude Code")).toContain(`${GREEN}❯${ESC}[39m ${GREEN}[x]${ESC}[39m${BOLD} Claude Code${ESC}[22m`);
    expect(lineWith(lines, "Codex")).toContain(`${GREEN}[x]${ESC}[39m Codex`);
    expect(lineWith(lines, "Read sessions")).toContain(`${GREEN}[x]${ESC}[39m Read sessions`);
    expect(lineWith(lines, "Sync on start")).toContain(`${GREEN}[x]${ESC}[39m Sync on start`);
    expect(lineWith(lines, "Read skills")).not.toContain(`${GREEN}[`);
    expect(lineWith(lines, "Check for updates")).toContain(`${GREEN}[x]${ESC}[39m Check for updates`);
    expect(lines.filter((line) => line.includes(`${GREEN}[x]`))).toHaveLength(5); // Claude Code, Codex, Read sessions, Sync on start, Check for updates.
    expect(lines.filter((line) => line.includes(`${GREEN}❯`))).toHaveLength(1);
  });

  it("draws the Backup part's row with no checkbox, its label plain, and the mark that says it opens a page dim, so it reads without colour too", () => {
    const line = lineWith(lines, "Restore from a backup");
    expect(strip(line)).toBe(`│   Restore from a backup... ›${" ".repeat(49)}│`);
    expect(line).toContain(`Restore from a backup...${DIM} ›${ESC}[22m`);
    expect(strip(line)).not.toMatch(/\[[x ]\]/);
  });

  it("keeps `experimental` magenta and `(not found)` yellow, as they were", () => {
    const line = lineWith(lines, "OpenCode");
    expect(line).toContain(`${MAGENTA}  experimental${YELLOW}  (not found)${ESC}[39m`);
  });
});

describe("the unframed Settings and first-start page colours", () => {
  it("keeps the green checked boxes and mark and the plain headings with no border, one line short of the panels and below 40 columns", () => {
    for (const lines of [draw({ first: false, height: 20 }).lines(), draw({ first: false, width: 39 }).lines()]) {
      expect(lines.map(strip).join("\n")).not.toMatch(/[╭│╰]/);
      expect(lineWith(lines, "Claude Code")).toContain(`${GREEN}❯${ESC}[39m ${GREEN}[x]${ESC}[39m`);
      expect(lineWith(lines, "CLIs")).toBe(`${BOLD} CLIs${ESC}[22m`);
      expect(lineWith(lines, "Options")).toBe(`${BOLD} Options${ESC}[22m`);
      expect(lineWith(lines, "Backup")).toBe(`${BOLD} Backup${ESC}[22m`);
    }
  });

  it("draws the first start's panels green too, under the art and the welcome block, which keep their own styles", () => {
    const lines = draw({ height: 25 }).lines();
    expect(lineWith(lines, "╭─ CLIs").startsWith(GREEN)).toBe(true);
    expect(lineWith(lines, "Welcome to Jarbas.")).toBe(`${BOLD} Welcome to Jarbas.${ESC}[22m`);
    expect(lineWith(lines, "Before you start")).toBe(" Before you start, choose what Jarbas may do.");
  });
});
