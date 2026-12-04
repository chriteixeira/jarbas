import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `confirm-dialog-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import type { McpView } from "../../../../inventory/mcp/mcp-view.js";
import { McpScreen } from "./mcp-screen.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const CLAUDE = `${ESC}[38;2;217;119;87m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (frame: string, text: string): string => frame.split("\n").find((line) => strip(line).includes(text)) ?? "";

const MCP: McpView = {
  rows: [
    { name: "alpha", type: "stdio", agents: [{ provider: "claude-code", disabled: false }] },
    { name: "beta", type: "stdio", agents: [{ provider: "claude-code", disabled: false }] },
  ],
  states: [{ kind: "state", provider: "opencode", text: "no config file" }],
};

const mcp = (height: number, width: number, view = MCP): string => render(<McpScreen view={view} height={height} width={width} onClose={vi.fn()} />).lastFrame() ?? "";

describe("the framed MCP servers page", () => {
  const frame = mcp(24, 50);

  it("draws the border and the title in the Jarbas green, the title bold and the count plain", () => {
    const [top, header, selected, other, bottom] = frame.split("\n") as [string, string, string, string, string];
    expect(top).toBe(`${GREEN}╭─ ${BOLD}MCP servers${ESC}[22m ────────────────────── ${ESC}[39m2 servers${GREEN} ─╮${ESC}[39m`);
    for (const line of [header, selected, other]) {
      expect(line.startsWith(`${GREEN}│${ESC}[39m`), strip(line)).toBe(true);
      expect(line.endsWith(`${GREEN}│${ESC}[39m`), strip(line)).toBe(true);
    }
    expect(bottom).toBe(`${GREEN}╰${"─".repeat(48)}╯${ESC}[39m`);
  });

  it("draws the column header dim, with no bold and no cyan", () => {
    const header = lineWith(frame, "Server");
    expect(header).toContain(`${DIM}  Server            Type     Agents${ESC}[22m`);
    expect(header).not.toContain(`${ESC}[36m`);
    expect(header).not.toContain(BOLD);
  });

  it("marks the selected row with a green ❯ inside its inverse, with no agent colour on it, and keeps the agent colour on the others", () => {
    const selected = lineWith(frame, "alpha");
    expect(selected).toContain(`${INVERSE}${GREEN}❯${ESC}[39m alpha             stdio    Claude${ESC}[27m`);
    expect(selected).not.toContain(CLAUDE);
    expect(lineWith(frame, "beta")).toContain(`stdio    ${CLAUDE}Claude${ESC}[39m`);
    expect(lineWith(frame, "beta")).not.toContain("❯");
  });

  it("draws the state line under the panel in no green, with its own agent colour for the label, and the description dim", () => {
    const state = lineWith(frame, "no config file");
    expect(state).not.toContain(GREEN);
    expect(state.startsWith(" ")).toBe(true);
    expect(lineWith(frame, "A local program")).toBe(`${DIM} A local program the CLI starts (stdio).${ESC}[22m`);
  });
});

describe("the unframed MCP servers page", () => {
  it("keeps the new mark and the dim header with no border, and draws the title bold in no colour", () => {
    const narrow = mcp(24, 39);
    expect(narrow).not.toMatch(/[╭│╰]/);
    expect(lineWith(narrow, "MCP servers")).toBe(`${BOLD} MCP servers${ESC}[22m`);
    expect(lineWith(narrow, "Server")).toContain(`${DIM}   Server`); // The indent and the two columns of the mark, then the header.
    expect(lineWith(narrow, "alpha")).toContain(`${INVERSE} ${GREEN}❯${ESC}[39m alpha`); // The row is inverse from its indent, as it always was.
    const short = mcp(7, 80); // One line short of the panel for these two servers.
    expect(short).not.toMatch(/[╭│╰]/);
    expect(lineWith(short, "alpha")).toContain(`${INVERSE} ${GREEN}❯${ESC}[39m alpha`);
    expect(lineWith(short, "MCP servers")).toBe(`${BOLD} MCP servers${ESC}[22m`);
  });

  it("draws a note alone with no panel and no green", () => {
    const note = mcp(24, 80, { rows: [], states: [{ kind: "note", text: "No MCP servers found." }] });
    expect(note).not.toContain(GREEN);
    expect(strip(note).split("\n").slice(0, 3)).toEqual([" MCP servers", "", " No MCP servers found."]);
  });
});
