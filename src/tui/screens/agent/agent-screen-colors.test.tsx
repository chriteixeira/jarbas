import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import { AgentScreen } from "./agent-screen.js";
import type { AgentOverview, LimitLevel } from "./agent-overview.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const AMBER = `${ESC}[38;2;229;192;123m`;
const RED = `${ESC}[31m`;
const DIM = `${ESC}[2m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

const limit = (percent: number, level: LimitLevel): AgentOverview["lines"][number] => ({ field: "limit-1", label: "5-hour", value: `${String(percent)}% used`, limit: { percent, level } });
const frame = (overview: AgentOverview): string => render(<AgentScreen overview={overview} height={10} width={80} onClose={vi.fn()} />).lastFrame() ?? "";
const lineWith = (text: string, drawn: string): string => drawn.split("\n").find((line) => strip(line).includes(text)) ?? "";

describe("AgentScreen colours", () => {
  it.each<[LimitLevel, number, string]>([["low", 42, GREEN], ["high", 80, AMBER], ["critical", 95, RED]])("draws the used part of a %s bar in its colour, the rest dim", (level, percent, colour) => {
    const line = lineWith("% used", frame({ title: "Codex", lines: [limit(percent, level)] }));
    const used = "█".repeat(Math.round(percent / 5));
    expect(line).toContain(`${colour}${used}`);
    expect(line).toContain(`${DIM}${"░".repeat(20 - used.length)}`);
    expect(strip(line)).toContain(`${String(percent)}% used`); // The colour is never the only signal.
  });

  it("draws the alert in red, above the panel", () => {
    const drawn = frame({ title: "Codex", lines: [{ field: "installed", label: "Installed", value: "yes" }], alert: "The account and usage limits could not be read." });
    expect(drawn.split("\n")[0]).toContain(`${RED} The account and usage limits could not be read.`);
  });
});
