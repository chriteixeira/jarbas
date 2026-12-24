import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends.
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup, render } from "ink-testing-library";
import type { McpView } from "../inventory/mcp/mcp-view.js";
import type { SkillsView } from "../inventory/skills/skills-view.js";
import type { InventoryRow } from "../inventory/rows.js";
import { entry, press } from "../../test/tui-fixtures.js";
import { DetailsContent } from "./screens/sessions/details-box.js";
import { HomeScreen } from "./screens/home/home-screen.js";
import { McpScreen } from "./screens/areas/mcp/mcp-screen.js";
import { SessionList } from "./screens/sessions/session-list.js";
import { SetupScreen } from "./screens/setup/setup-screen.js";
import { SkillsScreen } from "./screens/areas/skills/skills-screen.js";
import { WORDMARK_COLOR } from "./components/terminal-art.js";
import type { SessionListProps } from "./screens/sessions/session-list.js";
import { cellWidth } from "../text.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
/** The start of a true colour foreground, as chalk writes it, for the three agents. */
const START = { claude: `${ESC}[38;2;217;119;87m`, codex: `${ESC}[38;2;16;163;127m`, opencode: `${ESC}[38;2;138;138;138m` } as const;
const COLOUR_START = /\u001B\[38;2;\d+;\d+;\d+m/;
/** The start of the Jarbas green, the colour of the panels' borders and of the checked boxes. */
const ACCENT_START = `${ESC}[38;2;111;168;106m`;
/** Any true colour but the Jarbas green: the frame's border and the selected mark are green, so a line in a panel is checked for every other colour. */
const COLOUR_BUT_GREEN = /\u001B\[38;2;(?!111;168;106)\d+;\d+;\d+m/;
const DIM = `${ESC}[2m`;
const AGENT_START = { "claude-code": START.claude, codex: START.codex, opencode: START.opencode } as const;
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
        onOpen={vi.fn()} onOpenMenu={vi.fn()} onOpenAndQuit={vi.fn()} onOpenNewTab={vi.fn()} onHome={vi.fn()} onReload={vi.fn()} {...props}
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
        const selected = frame.split("\n").find((line) => strip(line).startsWith("│ ❯ ")) ?? "";
        expect(strip(selected)).toContain(`Row ${first}`);
        expect(strip(selected)).toContain(labels[first]);
        expect(selected).toContain(INVERSE);
        expect(selected).not.toMatch(COLOUR_BUT_GREEN);
        // The row below it is not selected, and has its colour.
        const next = providers.find((provider) => provider !== first) ?? "codex";
        expect(lineWith(frame, `Row ${next}`)).toContain(AGENT_START[next]);
      }
    });

    it("keeps the header dim, with no agent colour and no bold cyan", () => {
      const header = lineWith(draw().lastFrame() ?? "", "Agent");
      expect(header).not.toContain(START.claude);
      expect(header).not.toContain(START.codex);
      expect(header).not.toContain(START.opencode);
      expect(header).not.toContain(`${ESC}[36m`); // No longer the bold cyan: the header is dim, inside the panel.
      expect(header).toContain(`${DIM}  Date`);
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
    const draw = (width = 80, height = 24) => (render(<HomeScreen rows={rows} sessionCount={15} sync={{ kind: "running" }} height={height} width={width} timeZone="UTC" version="0.0.0" active onOpenArea={vi.fn()} onOpenAgent={vi.fn()} onReload={vi.fn()} onQuit={vi.fn()} />).lastFrame() ?? "");

    it("colours the Agent cell of each CLI row in its agent's colour, with the label text kept", () => {
      const frame = draw();
      expect(coloured(lineWith(frame, "2.1.150"), START.claude)?.trim()).toBe("Claude");
      expect(coloured(lineWith(frame, "0.167.2"), START.codex)?.trim()).toBe("Codex");
      // The next colour (the status word) ends the agent colour in the escape codes, so the run is read up to the first reset.
      expect(coloured(lineWith(frame, "not found"), START.opencode)).toMatch(/^OpenCode/);
    });

    it("colours the experimental word magenta, apart from the agent colour, with the word kept for a screen without colour", () => {
      const line = lineWith(draw(), "not found");
      expect(coloured(line, `${ESC}[35m`)?.trim()).toBe("experimental");
      expect(strip(line)).toContain("OpenCode experimental");
      expect(line).not.toContain(`${ESC}[35mOpenCode`);
      expect(lineWith(draw(), "2.1.150")).not.toContain(`${ESC}[35m`);
    });

    it("colours nothing else of the table: the header and the other columns have no agent colour", () => {
      const frame = draw();
      for (const start of Object.values(START)) expect(lineWith(frame, "Sessions  ")).not.toContain(start);
      for (const line of frame.split("\n")) {
        if (!/^│ (Claude|Codex|OpenCode)/.test(strip(line))) continue;
        // After the Agent cell is closed, no further colour starts, up to the panel's own right border (in the Jarbas green).
        const agentAt = line.search(/\u001B\[38;2;(?:217;119;87|16;163;127|138;138;138)m/);
        expect(line.slice(line.indexOf(`${ESC}[39m`, agentAt), line.lastIndexOf(ACCENT_START))).not.toMatch(COLOUR_START);
      }
    });

    it("draws the wordmark in the light green of the logo, the version bold beside it, and the tagline dim, and nothing else of the header in colour", () => {
      const light = `${ESC}[38;2;111;168;106m`;
      expect(WORDMARK_COLOR).toBe("#6FA86A");
      const header = draw().split("\n").slice(0, 3);
      expect(coloured(header[0] ?? "", light)).toBe("  █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀");
      expect(coloured(header[1] ?? "", light)).toBe("█▄█ █▀█ █▀▄ █▄█ █▀█ ▄█");
      expect(strip(header[1] ?? "")).toMatch(/ {2}0\.0\.0$/);
      expect(header.join("\n")).not.toMatch(/\u001B\[38;2;(?!111;168;106)/);
    });

    it("keeps the text, the line widths, and the cutting as without colour", () => {
      for (const width of [10, 30, 60, 80]) {
        for (const line of draw(width, 12).split("\n")) expect(cellWidth(strip(line)), `width ${String(width)}`).toBeLessThanOrEqual(width);
      }
      expect(strip(draw(80)).split("\n")[6]).toBe("│   Claude                 2.1.150                     12                      │");
    });

    it("colours only the part of the Agent cell that was left after cutting", () => {
      const claudeLine = lineWith(draw(10, 12), "Clau");
      expect(claudeLine).toContain(START.claude);
      expect(strip(claudeLine).length).toBeLessThanOrEqual(10);
    });
  });

  describe("the MCP servers screen", () => {
    const view: McpView = {
      rows: [
        { name: "first", type: "stdio", agents: [{ provider: "claude-code", disabled: false }] },
        { name: "files", type: "mixed", agents: [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: true }] },
      ],
      states: [{ kind: "state", provider: "codex", text: "no config file" }, { kind: "note", text: "a note" }],
    };
    const frame = (): string => render(<McpScreen view={view} height={16} width={80} onClose={vi.fn()} />).lastFrame() ?? "";

    it("colours each label of an unselected row in its agent's colour, with the separator plain and the suffix dim; draws the selected row inverted with no agent colour; a note has no agent colour", () => {
      const out = frame();
      const files = lineWith(out, "files");
      expect(coloured(files, START.claude)).toBe("Claude");
      expect(coloured(files, START.codex)).toBe("Codex");
      expect(files).not.toMatch(/\u001B\[38;2;(?!217;119;87|16;163;127|111;168;106)/); // Only the two agents' colours and the frame's green are on the line.
      expect(files).toContain(`${ESC}[2m (disabled)${ESC}[22m`);
      const selected = lineWith(out, "first");
      expect(selected).toContain(INVERSE);
      expect(selected).not.toMatch(COLOUR_BUT_GREEN);
      expect(coloured(lineWith(out, "no config file"), START.codex)).toBe("Codex");
      expect(lineWith(out, "a note")).not.toMatch(COLOUR_START);
      expect(lineWith(out, "Server ")).not.toMatch(COLOUR_BUT_GREEN); // The header is dim, with no colour of its own.
    });
  });

  describe("the Skills screen", () => {
    const view: SkillsView = {
      rows: [
        { name: "first", agents: [{ provider: "claude-code", sources: ["own"] }] },
        { name: "both", agents: [{ provider: "claude-code", sources: ["own"] }, { provider: "codex", sources: ["own"] }] },
      ],
      states: [{ kind: "state", provider: "codex", text: "unreadable" }],
    };
    const frame = (): string => render(<SkillsScreen view={view} height={16} width={80} onClose={vi.fn()} />).lastFrame() ?? "";

    it("colours the CLIs of an unselected row in their agent colours with the separator plain, draws the selected row inverted with no agent colour, and keeps the header and the sources uncoloured", () => {
      const out = frame();
      const both = lineWith(out, "both");
      expect(coloured(both, START.claude)).toBe("Claude");
      expect(coloured(both, START.codex)).toBe("Codex");
      expect(both).not.toMatch(/\u001B\[38;2;(?!217;119;87|16;163;127|111;168;106)/);
      const selected = lineWith(out, "first");
      expect(selected).toContain(INVERSE);
      expect(selected).not.toMatch(COLOUR_BUT_GREEN);
      expect(coloured(lineWith(out, "Codex: unreadable"), START.codex)).toBe("Codex");
      expect(lineWith(out, "Skill ")).not.toMatch(COLOUR_BUT_GREEN);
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

describe("the Setup screen's colours", () => {
  const GREEN = ACCENT_START; // A checked box is in the Jarbas green, the same as the panels.
  const YELLOW = `${ESC}[33m`;
  const MAGENTA = `${ESC}[35m`;
  const RED = `${ESC}[31m`;
  const draw = (notice?: string) => render(<SetupScreen initial={{ clis: ["claude-code"], features: ["sync"], syncOnStart: true, checkUpdates: false }} installed={new Set(["claude-code", "codex"])} first height={25} width={80} active notice={notice} onSave={vi.fn()} onLeave={vi.fn()} onOpenCreate={vi.fn()} onOpenRestore={vi.fn()} onQuit={vi.fn()} />).lastFrame() ?? "";

  it("colours a checked box green, `(not found)` yellow, and `experimental` magenta, each only where it belongs, and leaves an unchecked box plain", () => {
    const frame = draw();
    expect(lineWith(frame, "Claude Code")).toContain(`${GREEN}[x]${ESC}[39m`);
    expect(lineWith(frame, "Read sessions")).toContain(`${GREEN}[x]${ESC}[39m`);
    expect(lineWith(frame, "Sync on start")).toContain(`${GREEN}[x]${ESC}[39m`);
    expect(frame.split("\n").filter((line) => line.includes(`${GREEN}[`))).toHaveLength(3); // Only the three checked boxes: an unchecked one is plain.
    expect(lineWith(frame, "Codex")).not.toContain(`${GREEN}[ ]`); // Unchecked: plain.
    expect(coloured(lineWith(frame, "OpenCode"), YELLOW)?.trim()).toBe("(not found)");
    // A colour ends at the first reset in the escape codes, and the next colour starts without one, so the magenta run is read up to there.
    expect(coloured(lineWith(frame, "OpenCode"), MAGENTA)?.trim()).toMatch(/^experimental/);
    expect(frame.split("\n").filter((line) => line.includes(YELLOW))).toHaveLength(1); // Codex is found; only OpenCode is not.
    expect(frame.split("\n").filter((line) => line.includes(MAGENTA))).toHaveLength(1);
  });

  it("reads the same without colour: every box, label, and word is text", () => {
    const lines = strip(draw()).split("\n");
    const top = lines.findIndex((line) => line.startsWith("╭─ CLIs "));
    expect(lines.slice(top + 1, top + 12)).toEqual([
      "│ ❯ [x] Claude Code                                                            │",
      "│   [ ] Codex                                                                  │",
      "│   [ ] OpenCode  experimental  (not found)                                    │",
      `╰${"─".repeat(78)}╯`,
      `╭─ Options ${"─".repeat(68)}╮`,
      "│   [x] Read sessions                                                          │",
      "│   [ ] Read MCP servers                                                       │",
      "│   [ ] Read skills                                                            │",
      "│   [ ] Show running sessions                                                  │",
      "│   [ ] Show usage limits                                                      │",
      "│   [x] Sync on start                                                          │",
    ]);
  });

  it("uses red for a failure only: nothing is red until a save fails", () => {
    expect(draw()).not.toContain(RED);
    const frame = draw("The setup could not be saved: the config file could not be used.");
    expect(coloured(lineWith(frame, "could not be saved"), RED)).toBe(" The setup could not be saved: the config file could not be used.");
  });
});

describe("code spans in the fixed texts", () => {
  const CYAN = `${ESC}[36m`;
  const setup = (height = 24, width = 80) => render(<SetupScreen initial={{ clis: ["claude-code"], features: ["sync"], syncOnStart: true, checkUpdates: true }} installed={new Set(["claude-code", "codex"])} first={false} height={height} width={width} active onSave={vi.fn()} onLeave={vi.fn()} onOpenCreate={vi.fn()} onOpenRestore={vi.fn()} onQuit={vi.fn()} />);

  it("draws a span between backticks in cyan, without the backticks, in the description bar", () => {
    const line = lineWith(setup().lastFrame() ?? "", "Claude Code sessions");
    expect(coloured(line, CYAN)).toBe("claude --version");
    expect(strip(line)).toBe(" Lists your Claude Code sessions and runs claude --version at start.");
    expect(line).not.toContain("`");
  });

  it("draws the spans of the details popup in cyan without the backticks, and keeps every line inside the frame", async () => {
    const view = setup();
    await press(view.stdin, "j", "?");
    await vi.waitFor(() => { expect(strip(view.lastFrame() ?? "")).toContain("╭─ Codex"); });
    const frame = view.lastFrame() ?? "";
    expect(frame).not.toContain("`");
    expect(coloured(lineWith(frame, "app-server mode"), CYAN)).toBe("codex");
    for (const line of frame.split("\n")) expect(cellWidth(strip(line)), strip(line)).toBeLessThanOrEqual(80);
    // The frame closes in the same column on every text line: the backticks took no cell.
    const rights = frame.split("\n").map(strip).filter((line) => line.startsWith("│ ")).map((line) => cellWidth(line));
    expect(new Set(rights).size).toBe(1);
  });

  it("draws them in the full-screen fallback too, and cuts by the visible width: nothing is cut early", async () => {
    const view = setup(6);
    await press(view.stdin, "j", "?");
    await vi.waitFor(() => { expect(strip(view.lastFrame() ?? "")).toContain(" Codex"); });
    const frame = view.lastFrame() ?? "";
    expect(frame).not.toContain("`");
    expect(coloured(lineWith(frame, "app-server mode"), CYAN)).toBe("codex");
    const narrow = setup(24, 30).lastFrame() ?? "";
    expect(strip(narrow)).toContain("…");
    expect(narrow).not.toContain("`");
    for (const line of narrow.split("\n")) expect(cellWidth(strip(line))).toBeLessThanOrEqual(30);
  });
});
