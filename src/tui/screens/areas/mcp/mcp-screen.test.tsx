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
  const view = render(<McpScreen view={FIVE} height={24} width={80} onClose={vi.fn()} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, lines };
}

describe("McpScreen", () => {
  it("draws, at 80 by 24, the panel with the title and the count in its top border, the column header, one row per server with the selection marked, the state lines under the panel, the description bar of the selected row, and the hints", () => {
    expect(draw().lines()).toEqual([
      "╭─ MCP servers ──────────────────────────────────────────────────── 4 servers ─╮",
      "│   Server                                   Type     Agents                   │",
      "│ ❯ alpha                                    stdio    Claude                   │",
      "│   beta                                     mixed    Claude, Codex (disabled) │",
      "│   docs                                     http     Codex                    │",
      "│   zeta                                     sse      Claude                   │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " OpenCode: no config file",
      "", "", "", "", "", "", "", "", "", "", "", "", "", "",
      " A local program the CLI starts (stdio).",
      " ↑↓ jk move · ? details · esc home",
    ]);
  });

  it("counts the servers in the top border, in the singular for one", () => {
    expect(draw({ view: { rows: [server("alpha")], states: [] } }).lines()[0]).toBe("╭─ MCP servers ───────────────────────────────────────────────────── 1 server ─╮");
    expect(draw({ view: { rows: Array.from({ length: 12 }, (_, index) => server(`s${String(index)}`)), states: [] } }).lines()[0]).toBe("╭─ MCP servers ─────────────────────────────────────────────────── 12 servers ─╮");
  });

  it("follows the selection with the description bar, which says that a switched off server is switched off, and opens the popup of the selected server on ?", async () => {
    const view = draw();
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(" The CLIs give this server different types (mixed). Switched off in Codex."); });
    await press(view.stdin, "?");
    await vi.waitFor(() => { expect(view.lines().filter((line) => line.startsWith("╭─")).at(-1)).toMatch(/^╭─ beta ─+╮$/); });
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
    expect(lines.join("\n")).not.toMatch(/[╭│╰─]/); // No rows: no panel, and nothing selected, so no description.
    expect(lines.at(-1)).toBe(" esc home");
  });

  it("draws the frame from the first height that has room for it: the title line, the blank under it, and the bar on 8 lines, the panel on 9", () => {
    expect(draw({ height: 8 }).lines()).toEqual([
      " MCP servers",
      "   Server                                    Type     Agents",
      " ❯ alpha                                     stdio    Claude",
      "   beta                                      mixed    Claude, Codex (disabled)",
      "   docs                                      http     Codex",
      " OpenCode: no config file",
      " A local program the CLI starts (stdio).",
      " ↑↓ jk move · ? details · esc home",
    ]);
    expect(draw({ height: 9 }).lines()).toEqual([
      "╭─ MCP servers ──────────────────────────────────────────────────── 4 servers ─╮",
      "│   Server                                   Type     Agents                   │",
      "│ ❯ alpha                                    stdio    Claude                   │",
      "│   beta                                     mixed    Claude, Codex (disabled) │",
      "│   docs                                     http     Codex                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " OpenCode: no config file",
      " A local program the CLI starts (stdio).",
      " ↑↓ jk move · ? details · esc home",
    ]);
  });

  it("draws the frame from 40 columns and today's unframed page, blank line under the title included, from 39 down, every line cut to the width", () => {
    expect(draw({ height: 12, width: 40 }).lines()).toEqual([
      "╭─ MCP servers ──────────── 4 servers ─╮",
      "│   Server            Type     Agents  │",
      "│ ❯ alpha             stdio    Claude  │",
      "│   beta              mixed    Claude… │",
      "│   docs              http     Codex   │",
      "│   zeta              sse      Claude  │",
      "╰──────────────────────────────────────╯",
      " OpenCode: no config file",
      "", "",
      " A local program the CLI starts (stdio).",
      " ↑↓ jk move · ? details · esc home",
    ]);
    expect(draw({ height: 12, width: 39 }).lines()).toEqual([
      " MCP servers",
      "",
      "   Server            Type     Agents",
      " ❯ alpha             stdio    Claude",
      "   beta              mixed    Claude,…",
      "   docs              http     Codex",
      "   zeta              sse      Claude",
      " OpenCode: no config file",
      "", "",
      " A local program the CLI starts (stdio…",
      " ↑↓ jk move · ? details · esc home",
    ]);
  });

  it("scrolls the rows inside the frame, the two border lines and the header counted, and says the whole count", async () => {
    const rows = Array.from({ length: 15 }, (_, index) => server(`server-${String(index).padStart(2, "0")}`));
    const view = draw({ view: { rows, states: [] }, height: 10 }); // Hints, bar, two borders, header: five rows.
    const names = (): string[] => view.lines().filter((line) => /server-\d\d/.test(line)).map((line) => line.slice(4, 13).trim());
    expect(view.lines()[0]).toBe("╭─ MCP servers ─────────────────────────────────────────────────── 15 servers ─╮");
    expect(names()).toEqual(["server-00", "server-01", "server-02", "server-03", "server-04"]);
    expect(view.lines()).toHaveLength(10);
    expect(view.lines()[7]).toMatch(/^╰─+╯$/);
    for (let index = 0; index < 6; index += 1) view.stdin.write("j");
    await vi.waitFor(() => { expect(view.lines().find((line) => line.startsWith("│ ❯ "))).toContain("server-06"); });
    expect(names()).toEqual(["server-02", "server-03", "server-04", "server-05", "server-06"]);
    expect(view.lines()[0]).toContain("15 servers"); // The count is of the servers, not of the position.
    expect(view.lines()[7]).toMatch(/^╰─+╯$/);
  });

  it.each([...BOUNDARY_HEIGHTS, 10, 12, 16, 17])("fills exactly %i lines at 80, 40, 39, 30, and 20 columns, never wraps, and keeps the frame within the height", (height) => {
    for (const width of [80, 40, 39, 30, 20]) {
      const lines = draw({ height, width, view: { rows: [server("n".repeat(80), { type: "unknown", agents: BOTH }), ...FIVE.rows], states: FIVE.states } }).lines();
      expect(lines).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
      const framed = lines.some((line) => line.startsWith("╭"));
      expect(framed, `frame at ${String(height)}x${String(width)}`).toBe(width >= 40 && height >= 9);
      if (framed) expect(lines.filter((line) => line.startsWith("╰")), `closed at ${String(height)}x${String(width)}`).toHaveLength(1);
    }
  });
});
