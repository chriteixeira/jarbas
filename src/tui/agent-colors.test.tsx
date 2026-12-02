import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends.
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import type { McpView } from "../inventory/mcp-view.js";
import type { InventoryRow } from "../inventory/rows.js";
import { entry } from "../../test/tui-fixtures.js";
import { DetailsContent } from "./details-box.js";
import { HomeScreen } from "./home-screen.js";
import { McpScreen } from "./mcp-screen.js";
import { SessionList } from "./session-list.js";
import { SLOPE_LEFT, SLOPE_RIGHT } from "./terminal-art.js";
import type { SessionListProps } from "./session-list.js";
import { cellWidth } from "./text.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
/** The start of a true colour foreground, as chalk writes it, for the three agents. */
const START = { claude: `${ESC}[38;2;217;119;87m`, codex: `${ESC}[38;2;16;163;127m`, opencode: `${ESC}[38;2;138;138;138m` } as const;
const COLOUR_START = /\u001B\[38;2;\d+;\d+;\d+m/;
const INVERSE = `${ESC}[7m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

/** The text between the colour start and the next reset or colour end: what a colour wraps. */
function coloured(line: string, start: string): string | undefined {
  const at = line.indexOf(start);
  if (at === -1) return undefined;
  const rest = line.slice(at + start.length);
  return strip(rest.slice(0, rest.search(/\u001B\[39m/)));
}

const lineWith = (frame: string, text: string): string => frame.split("\n").find((line) => strip(line).includes(text)) ?? "";

describe("agent colours on screen", () => {
  describe("the session list", () => {
    const items = [
      entry({ provider: "claude-code", title: "First", native: { updatedAt: "2026-11-17T10:00:03.000Z" } }),
      entry({ provider: "codex", title: "Second", native: { updatedAt: "2026-11-17T10:00:02.000Z" } }),
      entry({ provider: "opencode", title: "Third", native: { updatedAt: "2026-11-17T10:00:01.000Z" } }),
    ];
    const draw = (props: Partial<SessionListProps> = {}) => render(
      <SessionList
        entries={items} scope={{ folder: "/work", global: true }} height={12} width={80} home="/home/me" timeZone="UTC" status="" active
        onOpen={vi.fn()} onOpenMenu={vi.fn()} onOpenAndQuit={vi.fn()} onOpenNewTab={vi.fn()} onHome={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} {...props}
      />,
    );

    it("colours the Agent cell of every unselected row in its agent's colour, and the label text stays", () => {
      const frame = draw().lastFrame() ?? "";
      expect(coloured(lineWith(frame, "Second"), START.codex)?.trim()).toBe("Codex");
      expect(coloured(lineWith(frame, "Third"), START.opencode)?.trim()).toBe("OpenCode");
      expect(lineWith(frame, "Second")).not.toContain(START.claude);
    });

    it("draws the selected row without an agent colour, inverted, whichever agent it is", () => {
      const providers = ["claude-code", "codex", "opencode"] as const;
      const labels = { "claude-code": "Claude", codex: "Codex", opencode: "OpenCode" } as const;
      for (const first of providers) {
        // The newest entry is listed first, so it is the selected one.
        const entries = [first, ...providers.filter((provider) => provider !== first)].map((provider, index) => entry({ provider, title: `Row ${provider}`, native: { updatedAt: `2026-11-17T10:00:0${String(9 - index)}.000Z` } }));
        const frame = draw({ entries }).lastFrame() ?? "";
        const selected = frame.split("\n").find((line) => strip(line).startsWith("│ > ")) ?? "";
        expect(strip(selected)).toContain(`Row ${first}`);
        expect(strip(selected)).toContain(labels[first]);
        expect(selected).toContain(INVERSE);
        expect(selected).not.toMatch(COLOUR_START);
        // The row below it is not selected, and has its colour.
        const next = providers.find((provider) => provider !== first) ?? "codex";
        expect(lineWith(frame, `Row ${next}`)).toMatch(COLOUR_START);
      }
    });

    it("keeps the header in the header style, with no agent colour", () => {
      const header = lineWith(draw().lastFrame() ?? "", "Agent");
      expect(header).not.toContain(START.claude);
      expect(header).not.toContain(START.codex);
      expect(header).not.toContain(START.opencode);
      expect(header).toContain(`${ESC}[36m`); // The header's bold cyan.
    });

    it("leaves widths and cutting as they were: the colour only wraps the cell text", () => {
      for (const width of [20, 40, 80]) {
        const frame = draw({ width }).lastFrame() ?? "";
        for (const line of frame.split("\n")) expect(cellWidth(strip(line))).toBeLessThanOrEqual(width);
      }
      expect(strip(draw({ width: 80 }).lastFrame() ?? "")).toContain("10:00  Codex");
    });
  });

  describe("the Home screen", () => {
    const rows: InventoryRow[] = [
      { provider: "claude-code", installed: "yes", version: "2.1.150", sessions: 12, lastUsed: "2026-11-20T08:30:00.000Z" },
      { provider: "codex", installed: "yes", version: "0.167.2", sessions: 3, lastUsed: "2026-11-18T10:00:00.000Z" },
      { provider: "opencode", installed: "not found", version: "", sessions: 0 },
    ];
    const draw = (width = 80, height = 24) => (render(<HomeScreen rows={rows} sessionCount={15} sync={{ kind: "running" }} height={height} width={width} timeZone="UTC" version="0.0.0" active onOpenArea={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} />).lastFrame() ?? "");

    it("colours the Agent cell of each CLI row in its agent's colour, with the label text kept", () => {
      const frame = draw();
      expect(coloured(lineWith(frame, "12  20/11/26"), START.claude)?.trim()).toBe("Claude");
      expect(coloured(lineWith(frame, "0.167.2"), START.codex)?.trim()).toBe("Codex");
      expect(coloured(lineWith(frame, "not found"), START.opencode)?.trim()).toBe("OpenCode");
    });

    it("colours nothing else of the table: the header and the other columns have no agent colour", () => {
      const frame = draw();
      for (const start of Object.values(START)) expect(lineWith(frame, "Installed")).not.toContain(start);
      for (const line of frame.split("\n")) {
        if (!/^ (Claude|Codex|OpenCode)/.test(strip(line))) continue;
        // After the Agent cell is closed, no further colour starts.
        expect(line.slice(line.search(/\u001B\[39m/))).not.toMatch(COLOUR_START);
      }
    });

    it("draws the left slope of the art in the light green of the logo and the right slope in the dark green, and nothing else of the art in colour", () => {
      const light = `${ESC}[38;2;111;168;106m`;
      const dark = `${ESC}[38;2;60;122;76m`;
      expect([SLOPE_LEFT, SLOPE_RIGHT]).toEqual(["#6FA86A", "#3C7A4C"]);
      const frame = draw();
      const peak = lineWith(frame, "\\   /\\");
      expect(coloured(peak, light)).toBe("/  \\");
      expect(coloured(peak, dark)).toBe("/\\");
      const base = frame.split("\n")[4] ?? "";
      expect(coloured(base, light)).toBe("/");
      expect(coloured(base, dark)).toBe("/      \\");
      expect(frame.split("\n").slice(0, 5).join("\n")).not.toMatch(/\u001B\[38;2;(?!111;168;106|60;122;76)/);
    });

    it("keeps the text, the line widths, and the cutting as without colour", () => {
      for (const width of [10, 30, 60, 80]) {
        for (const line of draw(width, 12).split("\n")) expect(cellWidth(strip(line)), `width ${String(width)}`).toBeLessThanOrEqual(width);
      }
      expect(strip(draw(80)).split("\n")[7]).toBe(" Claude    yes        2.1.150                     12  20/11/26 08:30");
    });

    it("colours only the part of the Agent cell that was left after cutting", () => {
      const claudeLine = lineWith(draw(10, 12), "Clau");
      expect(claudeLine).toContain(START.claude);
      expect(strip(claudeLine).length).toBeLessThanOrEqual(10);
    });
  });

  describe("the MCP servers screen", () => {
    const view: McpView = { table: true, lines: [
      { kind: "server", name: "files", type: "mixed", agents: [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: true }] },
      { kind: "state", provider: "codex", text: "no config file" },
      { kind: "note", text: "+2 more" },
    ] };
    const frame = (): string => render(<McpScreen view={view} height={16} width={80} onClose={vi.fn()} onQuit={vi.fn()} />).lastFrame() ?? "";

    it("colours each label in its agent's colour, with the separator and the dim suffix uncoloured; a note has no agent colour", () => {
      const out = frame();
      const files = lineWith(out, "files");
      expect(coloured(files, START.claude)).toBe("Claude");
      expect(coloured(files, START.codex)).toBe("Codex");
      expect(files).not.toMatch(/\u001B\[38;2;(?!217;119;87|16;163;127)/); // Only the two agents' colours are on the line.
      expect(files).toContain(`${ESC}[2m (disabled)${ESC}[22m`);
      expect(coloured(lineWith(out, "no config file"), START.codex)).toBe("Codex");
      expect(lineWith(out, "+2 more")).not.toMatch(COLOUR_START);
      expect(lineWith(out, "Server")).not.toMatch(COLOUR_START); // The header keeps its own style.
    });
  });

  describe("the Details box", () => {
    const lineOf = (provider: "claude-code" | "codex" | "opencode", width = 80): string => {
      const frame = render(<DetailsContent entry={entry({ provider, title: "T", native: { updatedAt: "2026-11-17T10:00:00.000Z" } })} home="/home/me" width={width} timeZone="UTC" />).lastFrame() ?? "";
      return lineWith(frame, "Agent");
    };

    it("colours the Agent value in its agent's colour, and nothing else on the line", () => {
      expect(coloured(lineOf("claude-code"), START.claude)?.trim()).toBe("Claude");
      expect(coloured(lineOf("codex"), START.codex)?.trim()).toBe("Codex");
      expect(coloured(lineOf("opencode"), START.opencode)?.trim()).toBe("OpenCode");
      expect(strip(lineOf("opencode"))).toBe("Size     -                Agent   OpenCode");
    });

    it("has no colour when the Agent value is left out for lack of width", () => {
      expect(lineOf("codex", 40)).toBe("");
    });
  });
});
