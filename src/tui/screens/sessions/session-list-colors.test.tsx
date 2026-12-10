import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { draw, sessions } from "../../../../test/session-list-fixtures.js";
import type { RunningStatus } from "../../../providers/running.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const AMBER = `${ESC}[38;2;229;192;123m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

describe("the Sessions page colours", () => {
  const lines = draw({ entries: sessions(3), height: 24, width: 80 }).lines();

  it("draws the Sessions panel's border and title (the scope with it) in the Jarbas green, the title bold, and the position plain", () => {
    expect(lines[0]).toBe(`${GREEN}╭─ ${BOLD}Sessions · all${ESC}[22m ${"─".repeat(55)} ${ESC}[39m1/3${GREEN} ─╮${ESC}[39m`);
    expect(lines[1]?.startsWith(`${GREEN}│${ESC}[39m`)).toBe(true);
    expect(lines.find((line) => strip(line).startsWith("╰"))).toContain(GREEN);
  });

  it("draws the Details panel the same way", () => {
    expect(lineWith(lines, "Details")).toBe(`${GREEN}╭─ ${BOLD}Details${ESC}[22m ${"─".repeat(68)}╮${ESC}[39m`);
  });

  it("draws the column header dim, not bold and not cyan, and the rule under it dim as before", () => {
    const header = lineWith(lines, "Date");
    expect(header).toContain(`${DIM}  `);
    expect(header).not.toContain(`${ESC}[36m`);
    expect(header).not.toContain(BOLD);
    expect(lines.find((line) => strip(line).startsWith("│ ─"))).toContain(`${DIM}${"─".repeat(76)}`);
  });

  it("marks the selected row with a green ❯ inside its inverse, and the other rows with two spaces", () => {
    expect(lineWith(lines, "Session 01")).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 17/11/26`);
    expect(strip(lineWith(lines, "Session 02")).startsWith("│   17/11/26")).toBe(true);
  });

  it("keeps the green mark when the page has no border (a short terminal)", () => {
    const short = draw({ entries: sessions(3), height: 4, width: 80 }).lines();
    expect(short[0]).toContain(`${INVERSE}${GREEN}❯${ESC}[39m 17/11/26`);
    expect(strip(short.join("\n"))).not.toMatch(/[╭│╰]/);
  });

  describe("the running marks", () => {
    const entries = sessions(4);
    const statuses: RunningStatus[] = ["idle", "busy", "waiting"];
    const running = new Map(statuses.map((status, index): [string, RunningStatus] => [entries[index + 1]?.id ?? "", status]));
    const marked = draw({ entries, running, height: 24, width: 80 }).lines();

    it("draws [idle] in the Jarbas green and [busy] and [waiting] in the amber, only the mark, on rows that are not selected", () => {
      expect(lineWith(marked, "Session 02")).toContain(`${GREEN} [idle]${ESC}[39m`);
      expect(lineWith(marked, "Session 03")).toContain(`${AMBER} [busy]${ESC}[39m`);
      expect(lineWith(marked, "Session 04")).toContain(`${AMBER} [waiting]${ESC}[39m`);
      expect(lineWith(marked, "Session 03")).not.toContain(`${AMBER}Session`);
    });

    it("draws the mark of the selected row without a colour under its inverse: the word alone carries it", () => {
      const selected = draw({ entries, running: new Map([[entries[0]?.id ?? "", "busy"]]), height: 24, width: 80 }).lines();
      const line = lineWith(selected, "Session 01");
      expect(line).toContain(INVERSE);
      expect(strip(line)).toContain(" [busy]");
      expect(line).not.toContain(AMBER);
      expect(line).toMatch(/Session 01 +\[busy\]/); // No colour code between the title and the mark.
    });
  });
});
