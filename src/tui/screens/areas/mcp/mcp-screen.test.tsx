import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { McpRow, McpView } from "../../../../inventory/mcp/mcp-view.js";
import { BOUNDARY_HEIGHTS, press } from "../../../../../test/tui-fixtures.js";
import { McpScreen } from "./mcp-screen.js";
import type { McpScreenProps } from "./mcp-screen.js";
import { visibleText } from "../../../components/code-spans.js";
import { mcpTexts } from "./mcp-texts.js";
import { cellWidth } from "../../../../text.js";

afterEach(() => { cleanup(); });

const server = (name: string, overrides: Partial<McpRow> = {}): McpRow => ({ name, type: "stdio", agents: [{ provider: "claude-code", disabled: false }], ...overrides });
const BOTH = [{ provider: "claude-code" as const, disabled: false }, { provider: "codex" as const, disabled: true }];
const FIVE: McpView = {
  rows: [server("alpha"), server("beta", { type: "mixed", agents: BOTH }), server("docs", { type: "http", agents: [{ provider: "codex", disabled: false }] }), server("zeta", { type: "sse" })],
  states: [{ kind: "state", provider: "opencode", text: "no config file" }],
};

function draw(props: Partial<McpScreenProps> = {}) {
  const view = render(<McpScreen view={FIVE} height={24} width={80} onClose={vi.fn()} onQuit={vi.fn()} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, lines };
}

describe("McpScreen", () => {
  it("draws, at 80 by 24, the title, the column header, one row per server with the selection marked, the state lines under the rows, the description bar of the selected row, and the hints", () => {
    expect(draw().lines()).toEqual([
      " MCP servers",
      "",
      "   Server                                    Type     Agents",
      " > alpha                                     stdio    Claude",
      "   beta                                      mixed    Claude, Codex (disabled)",
      "   docs                                      http     Codex",
      "   zeta                                      sse      Claude",
      " OpenCode: no config file",
      "", "", "", "", "", "", "", "", "", "", "", "",
      " ──────────────────────────────────────────────────────────────────────────────",
      " A local program the CLI starts (stdio).",
      " ──────────────────────────────────────────────────────────────────────────────",
      " ↑↓ jk move · ? details · esc home · q quit",
    ]);
  });

  it("follows the selection with the description bar, which says that a switched off server is switched off, and opens the popup of the selected server on ?", async () => {
    const view = draw();
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.lines().at(-3)).toBe(" The CLIs give this server different types (mixed). Switched off in Codex."); });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().find((line) => line.startsWith("╭─"))).toMatch(/^╭─ beta ─+╮$/); });
    const details = mcpTexts(server("beta", { type: "mixed", agents: BOTH })).details;
    expect(view.lines().slice(-(details.length + 3))).toEqual([
      "╭─ beta ───────────────────────────────────────────────────────────────────────╮",
      ...details.map((line) => `│ ${visibleText(line).padEnd(76)} │`),
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " ↑↓ jk scroll · ? back",
    ]);
  });

  it("draws a note alone, with no column header, no selectable row, and no `?` to press", () => {
    const lines = draw({ view: { rows: [], states: [{ kind: "note", text: "MCP servers: not checked. Check a CLI and Read MCP servers in Settings." }] } }).lines();
    expect(lines.slice(0, 3)).toEqual([" MCP servers", "", " MCP servers: not checked. Check a CLI and Read MCP servers in Settings."]);
    expect(lines.join("\n")).not.toContain("Server ");
    expect(lines.join("\n")).not.toContain("─────");
    expect(lines.at(-1)).toBe(" esc home · q quit");
  });

  it.each(BOUNDARY_HEIGHTS)("fills exactly %i lines at 80 columns and at 30, and never wraps", (height) => {
    for (const width of [80, 30]) {
      const lines = draw({ height, width, view: { rows: [server("n".repeat(80), { type: "unknown", agents: BOTH }), ...FIVE.rows], states: FIVE.states } }).lines();
      expect(lines).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
    }
  });
});
