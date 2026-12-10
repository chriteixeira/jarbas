import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `session-list-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import { JUMP_COLOR, DIVIDER_COLOR } from "../../components/accent.js";
import { OpenMenu } from "./open-menu.js";
import { JUMP_LABEL, openTargets, withJump } from "./open-targets.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const AMBER = `${ESC}[38;2;229;192;123m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

function lines(items: ReturnType<typeof withJump>): string[] {
  const view = render(<OpenMenu targets={items} rows={3} framed width={50} active onPick={vi.fn()} onClose={vi.fn()} />);
  return (view.lastFrame() ?? "").split("\n");
}

const targets = openTargets({ available: false, reason: "not inside tmux" }, { available: false, reason: "not in iTerm2" });

describe("the jump row's colour", () => {
  it("is the amber, written once: the divider's colour under another name", () => {
    expect(JUMP_COLOR).toBe(DIVIDER_COLOR);
    expect(AMBER).toBe(`${ESC}[38;2;${0xe5};${0xc0};${0x7b}m`);
  });

  it("draws the whole row in the amber, its words and selection mark in the text, and no other row in it", () => {
    const frame = lines(withJump(targets));
    const jump = frame.find((line) => strip(line).includes(JUMP_LABEL)) ?? "";
    expect(jump).toContain(AMBER);
    expect(jump).toContain(INVERSE); // Selected when the menu opens.
    expect(strip(jump)).toContain(`> 1 ${JUMP_LABEL}`);
    for (const line of frame.filter((row) => !strip(row).includes(JUMP_LABEL))) expect(line).not.toContain(AMBER);
  });

  it("draws no amber at all in the menu without the row", () => {
    expect(lines(targets).join("\n")).not.toContain(AMBER);
  });
});
