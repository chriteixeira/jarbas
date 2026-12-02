import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import type { McpLine, McpView } from "../inventory/mcp-view.js";
import { ALT_Q, BOUNDARY_HEIGHTS, CTRL_Q, ENTER, ESCAPE, KITTY, press } from "../../test/tui-fixtures.js";
import { McpScreen } from "./mcp-screen.js";
import type { McpScreenProps } from "./mcp-screen.js";
import { cellWidth } from "./text.js";

afterEach(() => { cleanup(); });

const server = (name: string, overrides: Partial<Extract<McpLine, { kind: "server" }>> = {}): McpLine => ({ kind: "server", name, type: "stdio", agents: [{ provider: "claude-code", disabled: false }], ...overrides });
const BOTH = [{ provider: "claude-code" as const, disabled: false }, { provider: "codex" as const, disabled: true }];
const FIVE: McpView = { table: true, lines: [server("alpha"), server("beta", { type: "mixed", agents: BOTH }), server("gamma"), server("zeta"), { kind: "state", provider: "opencode", text: "no config file" }] };

function draw(props: Partial<McpScreenProps> = {}) {
  const onClose = vi.fn();
  const onQuit = vi.fn();
  const view = render(<McpScreen view={FIVE} height={12} width={80} onClose={onClose} onQuit={onQuit} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onClose, onQuit, lines };
}

describe("McpScreen", () => {
  it("draws the MCP servers box with its header, one row per server, and the key hints, filling the height", () => {
    const { lines } = draw({ height: 12 });
    expect(lines()).toHaveLength(12);
    expect(lines()[0]).toMatch(/^╭─ MCP servers ─+╮$/);
    expect(lines()[1]).toMatch(/^│ Server\s+Type\s+Agents\s+│$/);
    expect(lines()[2]).toMatch(/^│ alpha\s+stdio\s+Claude\s+│$/);
    expect(lines()[3]).toMatch(/^│ beta\s+mixed\s+Claude, Codex \(disabled\)\s+│$/);
    expect(lines()[6]).toMatch(/^│ OpenCode: no config file\s+│$/);
    expect(lines()[7]).toMatch(/^╰─+╯$/);
    expect(lines()[11]).toBe(" esc home · q quit");
  });

  it("shows a fixed line, with no column header, when the block is not a table", () => {
    const text = "MCP servers: not checked. Allow with: mirante config inventory-consent grant";
    const lines = draw({ view: { table: false, lines: [{ kind: "note", text }] } }).lines();
    expect(lines[1]).toContain(text);
    expect(lines.join("\n")).not.toContain("Server ");
  });

  it("cuts its rows to the height and ends with `+N more`", () => {
    const lines = draw({ height: 8 }).lines();
    expect(lines).toHaveLength(8);
    expect(lines.filter((line) => line.includes("alpha") || line.includes("beta") || line.includes("gamma"))).toHaveLength(3);
    expect(lines.filter((line) => line.includes("+2 more"))).toHaveLength(1);
    expect(lines.at(-1)).toBe(" esc home · q quit");
  });

  it("at height 1 keeps only the key hints", () => {
    expect(draw({ height: 1 }).lines()).toEqual([" esc home · q quit"]);
  });

  it.each(BOUNDARY_HEIGHTS)("fills exactly %i lines at 80 columns and at 30, and never wraps", (height) => {
    for (const width of [80, 30]) {
      const lines = draw({ height, width, view: { table: true, lines: [server("n".repeat(80)), ...FIVE.lines] } }).lines();
      expect(lines).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
    }
  });

  describe("keys", () => {
    it.each([["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("go back to Home on %s", async (_name, key) => {
      const view = draw();
      await press(view.stdin, key);
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("quit on q", async () => {
      const view = draw();
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onClose).not.toHaveBeenCalled();
    });

    it.each([["Enter", ENTER], ["i", "i"], ["a paste of qq", "qq"], ["Ctrl+Q", CTRL_Q], ["Alt+Q", ALT_Q]])("ignore %s", async (_name, key) => {
      const view = draw();
      // Escape after it is the positive marker: its close is the proof that the key before it was handled, and did nothing.
      await press(view.stdin, key, ESCAPE);
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("ignore every key while the shell has taken them in the same tick (blocked)", async () => {
      let taken = true;
      const view = draw({ blocked: () => taken });
      await press(view.stdin, ESCAPE, "q");
      taken = false;
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onClose).not.toHaveBeenCalled();
    });
  });
});
