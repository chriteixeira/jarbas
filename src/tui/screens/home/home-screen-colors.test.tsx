import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { pressUntil } from "../../../../test/tui-fixtures.js";
import { draw } from "../../../../test/home-screen-fixtures.js";
import { ACCENT_COLOR, DIVIDER_COLOR } from "../../components/accent.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
/** The amber of the divider dot, as chalk writes it. */
const AMBER = `${ESC}[38;2;229;192;123m`;
const CLAUDE = `${ESC}[38;2;217;119;87m`;
const OPENCODE = `${ESC}[38;2;138;138;138m`;
const MAGENTA = `${ESC}[35m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

describe("the framed Home page colours", () => {
  const lines = draw({ height: 24 }).lines();

  it("draws the Agents panel's border and title in the Jarbas green, the title bold, and the Areas panel's border in the green with no title at all", () => {
    expect(lineWith(lines, "╭─ Agents")).toBe(`${GREEN}╭─ ${BOLD}Agents${ESC}[22m ${"─".repeat(69)}╮${ESC}[39m`);
    expect(lines.find((line) => strip(line) === `╭${"─".repeat(78)}╮`)).toBe(`${GREEN}╭${"─".repeat(78)}╮${ESC}[39m`);
    expect(lines.map(strip).join("\n")).not.toContain("Areas");
    expect(lines.filter((line) => strip(line).startsWith("╰") && line.startsWith(GREEN))).toHaveLength(2);
    for (const text of ["Claude", "Codex", "MCP servers", "Settings"]) {
      const line = lineWith(lines, text);
      expect(line.startsWith(`${GREEN}│${ESC}[39m`), text).toBe(true);
      expect(line.endsWith(`${GREEN}│${ESC}[39m`), text).toBe(true);
    }
  });

  it("draws the Agents column header dim, with no bold and no cyan, and the unselected rows with no mark and their agent colours", () => {
    const header = lineWith(lines, "Agent  ");
    expect(header).toContain(`${DIM}  Agent                  Version`); // The two columns of the mark are inside the dim run.
    expect(header).not.toContain(`${ESC}[36m`);
    expect(header).not.toContain(BOLD);
    expect(lineWith(lines, "2.1.150")).toContain(`${CLAUDE}Claude  ${ESC}[39m`);
    expect(strip(lineWith(lines, "2.1.150")).startsWith("│   Claude")).toBe(true); // Not selected: two spaces for the mark, no inverse.
    expect(lineWith(lines, "2.1.150")).not.toContain(INVERSE);
  });

  it("marks the selected area with a green ❯ inside its inverse, and draws the count in parentheses dim, outside the inverse, one space after the label", () => {
    const selected = lineWith(lines, "1 · Sessions");
    expect(selected).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 1 · Sessions${ESC}[27m`);
    expect(selected).toContain(`${ESC}[27m ${DIM}(15)${ESC}[22m`);
    expect(strip(lineWith(lines, "MCP servers")).startsWith("│   2 · MCP servers")).toBe(true);
  });

  it("draws the divider dot of an unselected area in the amber, alone: the number and the label keep their own style", () => {
    expect(DIVIDER_COLOR).toBe("#E5C07B");
    expect(AMBER).toBe(`${ESC}[38;2;${0xe5};${0xc0};${0x7b}m`);
    expect(DIVIDER_COLOR).not.toBe("#D97757"); // Not the Claude orange.
    for (const { number, label } of [{ number: "2", label: "MCP servers" }, { number: "3", label: "Skills" }, { number: "4", label: "Settings" }, { number: "5", label: "Restore" }]) {
      expect(lineWith(lines, label)).toContain(` ${number} ${AMBER}·${ESC}[39m ${label} `);
    }
    expect(lines.filter((line) => line.includes(AMBER))).toHaveLength(4); // The four unselected areas, nothing else on the page.
  });

  it("draws the divider of the selected area with no colour: under the inverse an amber dot would be an amber block, so it stays plain inside the row's inverse", () => {
    const selected = lineWith(lines, "1 · Sessions");
    expect(selected).not.toContain(AMBER);
    expect(selected).toContain(`${ESC}[39m 1 · Sessions${ESC}[27m`); // The number, the dot, and the label are one plain run after the mark.
    expect(ACCENT_COLOR).toBe("#6FA86A"); // The first accent is unchanged.
  });

  it("draws the sync line dim, under the Agents panel and outside it, and the description dim above the hints", () => {
    const at = lines.findIndex((line) => strip(line) === " Sync: finished at 10:05");
    expect(lines[at]).toBe(`${DIM} Sync: finished at 10:05${ESC}[22m`);
    expect(strip(lines[at - 1] ?? "").startsWith("╰")).toBe(true);
    expect(strip(lines[at + 1] ?? "")).toBe(`╭${"─".repeat(78)}╮`); // The untitled Areas panel.
    expect(lines.at(-2)).toBe(`${DIM} Browse your catalog's sessions and open one in its native CLI.${ESC}[22m`);
  });
});

describe("a selected agent row on Home", () => {
  it("is inverse with the green ❯, with no agent colour and no status colour inside the inverse, as the session list draws its selected row", async () => {
    const view = draw({ height: 24 });
    await pressUntil(view.stdin, "k", () => { expect(strip(lineWith(view.lines(), "OpenCode"))).toMatch(/^│ ❯ OpenCode experimental/); });
    const selected = lineWith(view.lines(), "OpenCode");
    expect(selected).toContain(`${INVERSE}${GREEN}❯${ESC}[39m OpenCode experimental  not found`);
    expect(selected).not.toContain(MAGENTA);
    expect(selected).not.toContain(OPENCODE);
    expect(lineWith(view.lines(), "1 · Sessions")).not.toContain(INVERSE); // One selection across both panels.
    await pressUntil(view.stdin, "k", () => { expect(strip(lineWith(view.lines(), "2.1.150"))).toMatch(/^│ ❯ Claude/); });
    expect(lineWith(view.lines(), "2.1.150")).not.toContain(CLAUDE);
    expect(lineWith(view.lines(), "OpenCode")).toContain(MAGENTA); // Unselected again: its status word has its colour back.
  });
});

describe("the unframed Home page colours", () => {
  it("keeps the new mark and the dim header with no border, one line short of the panels and below 40 columns", () => {
    for (const lines of [draw({ height: 18 }).lines(), draw({ width: 39 }).lines()]) {
      expect(lines.map(strip).join("\n")).not.toMatch(/[╭│╰]/);
      expect(lineWith(lines, "Agent  ")).toContain(`${DIM}   Agent`); // The indent and the mark's two columns are inside the dim run.
      expect(lineWith(lines, "Agent  ")).not.toContain(`${ESC}[36m`);
      expect(lineWith(lines, "1 · Sessions")).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 1 · Sessions`);
      expect(lineWith(lines, "MCP servers")).toContain(` 2 ${AMBER}·${ESC}[39m MCP servers`); // The divider in the amber in the unframed page too.
    }
  });
});

describe("the update line's colour", () => {
  it("is the whole line in the amber, the warn colour, and reads the same without it", () => {
    const line = lineWith(draw({ update: { version: "0.0.2", command: "npm install -g jarbas@latest" } }).lines(), "is available");
    expect(line).toBe(`${AMBER} Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest${ESC}[39m`);
  });
});
