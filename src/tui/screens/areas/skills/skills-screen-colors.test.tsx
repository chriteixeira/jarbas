import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import type { SkillsView } from "../../../../inventory/skills/skills-view.js";
import { SkillsScreen } from "./skills-screen.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (frame: string, text: string): string => frame.split("\n").find((line) => strip(line).includes(text)) ?? "";

const SKILLS: SkillsView = { rows: [{ name: "pdf", agents: [{ provider: "claude-code", sources: ["own"] }] }], states: [] };

describe("the framed Skills page", () => {
  const frame = render(<SkillsScreen view={SKILLS} height={24} width={50} onClose={vi.fn()} />).lastFrame() ?? "";

  it("draws the same panel in the green with its count, the dim header, and the green mark", () => {
    expect(frame.split("\n")[0]).toBe(`${GREEN}╭─ ${BOLD}Skills${ESC}[22m ${"─".repeat(29)} ${ESC}[39m1 skill${GREEN} ─╮${ESC}[39m`);
    expect(lineWith(frame, "Skill ")).toContain(`${DIM}  Skill`);
    expect(lineWith(frame, "pdf")).toContain(`${INVERSE}${GREEN}❯${ESC}[39m pdf`);
  });
});
