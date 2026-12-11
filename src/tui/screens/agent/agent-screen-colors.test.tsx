import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import { AgentScreen } from "./agent-screen.js";
import type { AgentOverview } from "./agent-overview.js";
import type { LimitLevel } from "../../lib/limits.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const AMBER = `${ESC}[38;2;229;192;123m`;
const RED = `${ESC}[31m`;
const DIM = `${ESC}[2m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

type Line = AgentOverview["sections"][number]["lines"][number];
const limit = (percent: number, level: LimitLevel): Line => ({ field: "limit-1", label: "5-hour", value: `${String(percent)}% used`, limit: { percent, level } });
const page = (lines: Line[], status?: AgentOverview["status"]): AgentOverview => ({ title: "Codex", sections: [{ key: "cli", title: "Codex", lines }], ...(status === undefined ? {} : { status }) });
const frame = (overview: AgentOverview): string => render(<AgentScreen overview={overview} height={10} width={80} onClose={vi.fn()} />).lastFrame() ?? "";
const lineWith = (text: string, drawn: string): string => drawn.split("\n").find((line) => strip(line).includes(text)) ?? "";

describe("AgentScreen colours", () => {
  it.each<[LimitLevel, number, string]>([["low", 42, GREEN], ["high", 80, AMBER], ["critical", 95, RED]])("draws the used part of a %s bar in its colour, the rest dim", (level, percent, colour) => {
    const line = lineWith("% used", frame(page([limit(percent, level)])));
    const used = "█".repeat(Math.round(percent / 5));
    expect(line).toContain(`${colour}${used}`);
    expect(line).toContain(`${DIM}${"░".repeat(20 - used.length)}`);
    expect(strip(line)).toContain(`${String(percent)}% used`); // The colour is never the only signal.
  });

  it("draws a value that is not there yet dim, and one that is there plain", () => {
    const drawn = frame(page([{ field: "installed", label: "Installed", value: "yes" }, { field: "account", label: "Account", value: "-", dim: true }]));
    expect(lineWith("Account", drawn)).toContain(`${DIM}Account    -${ESC}[22m`); // The dim label and the dim value are one dim run.
    expect(lineWith("Installed", drawn)).toContain(`${DIM}Installed  ${ESC}[22myes`); // The dim ends before the value.
  });

  it("draws a failed read in red on the status line, above the hints, with no spinner", () => {
    const lines = frame(page([{ field: "installed", label: "Installed", value: "yes" }], { text: "The account and usage limits could not be read.", busy: false })).split("\n");
    expect(lines.at(-2)).toContain(`${RED} The account and usage limits could not be read.`);
    expect(strip(lines.at(-2) ?? "")).toBe(" The account and usage limits could not be read.");
  });

  it("draws the spinner in the Jarbas green and the busy text dim", () => {
    const line = frame(page([{ field: "installed", label: "Installed", value: "yes" }], { text: "Checking the installation...", busy: true })).split("\n").at(-2) ?? "";
    expect(line).toContain(`${GREEN}⠋ `);
    expect(line).toContain(`${DIM}Checking the installation...`);
  });
});
