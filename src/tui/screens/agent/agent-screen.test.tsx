import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { BOUNDARY_HEIGHTS, ENTER, ESCAPE, KITTY, press } from "../../../../test/tui-fixtures.js";
import { AgentScreen } from "./agent-screen.js";
import type { AgentScreenProps } from "./agent-screen.js";
import { agentOverview } from "./agent-overview.js";
import type { AgentOverview } from "./agent-overview.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const CLAUDE: AgentOverview = {
  title: "Claude Code",
  sections: [{
    key: "cli", title: "Claude Code",
    lines: [
      { field: "installed", label: "Installed", value: "yes, native installer" },
      { field: "version", label: "Version", value: "2.1.150" },
      { field: "sessions", label: "Sessions", value: "6, last used 07/12/26 11:41" },
      { field: "mcp", label: "MCP servers", value: "-", dim: true },
      { field: "skills", label: "Skills", value: "off (turn on Read skills in Settings)" },
      { field: "config", label: "Config", value: "~/.claude.json" },
    ],
  }],
  status: { text: "Reading MCP servers and skills...", busy: true },
};
const UNCHECKED: AgentOverview = {
  title: "Codex",
  sections: [{ key: "cli", title: "Codex", lines: [{ field: "installed", label: "Installed", value: "not found" }, { field: "sessions", label: "Sessions", value: "0" }] }],
  note: "Codex is not checked in Settings.",
};

function draw(props: Partial<AgentScreenProps> = {}) {
  const onClose = vi.fn();
  const view = render(<AgentScreen overview={CLAUDE} height={24} width={80} onClose={onClose} {...props} />);
  const lines = (): string[] => (view.lastFrame() ?? "").split("\n");
  return { ...view, onClose, lines };
}

describe("AgentScreen", () => {
  it("draws, at 80 by 24, a panel titled with the full name holding the labels and the values in two columns, the status line, and the hint line last", () => {
    expect(draw().lines()).toEqual([
      "╭─ Claude Code ────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, native installer                                           │",
      "│ Version      2.1.150                                                         │",
      "│ Sessions     6, last used 07/12/26 11:41                                     │",
      "│ MCP servers  -                                                               │",
      "│ Skills       off (turn on Read skills in Settings)                           │",
      "│ Config       ~/.claude.json                                                  │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      ...Array<string>(14).fill(""),
      " ⠋ Reading MCP servers and skills...", // Drawn before the spinner's first tick.
      " esc home",
    ]);
  });

  it("draws the note of a CLI that is not checked under the panel, and keeps the status line's place blank when nothing runs", () => {
    expect(draw({ overview: UNCHECKED, height: 8 }).lines()).toEqual([
      "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
      "│ Installed  not found                                                         │",
      "│ Sessions   0                                                                 │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Codex is not checked in Settings.",
      "", "",
      " esc home",
    ]);
  });

  it("draws OpenCode, which has no account read, as its one panel with nothing on the status line", () => {
    const opencode = agentOverview({ row: { provider: "opencode", installed: "yes", method: "native", version: "2.4.2", sessions: 0 }, saved: { clis: ["opencode"], features: ["sync"] }, mcp: undefined, skills: undefined });
    expect(draw({ overview: opencode, height: 8 }).lines()).toEqual([
      "╭─ OpenCode ───────────────────────────────────────────────────────────────────╮",
      "│ Installed  yes, native installer                                             │",
      "│ Version    2.4.2                                                             │",
      "│ Sessions   0                                                                 │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      "",
      " esc home",
    ]);
  });

  it("drops the frame below 40 columns: the title, a blank line, and the lines, each cut to the width", () => {
    expect(draw({ width: 30, height: 11 }).lines()).toEqual([
      " Claude Code",
      "",
      " Installed    yes, native in…",
      " Version      2.1.150",
      " Sessions     6, last used 0…",
      " MCP servers  -",
      " Skills       off (turn on R…",
      " Config       ~/.claude.json",
      "",
      " ⠋ Reading MCP servers and sk…",
      " esc home",
    ]);
  });

  it("drops the frame first on a short terminal, then the other lines, keeping the title, the note, the status line, and the hint", () => {
    expect(draw({ height: 10 }).lines()[0]).toMatch(/^╭─ Claude Code ─/); // Exactly the height the frame needs.
    expect(draw({ height: 9 }).lines()).toEqual([
      " Claude Code",
      " Installed    yes, native installer",
      " Version      2.1.150",
      " Sessions     6, last used 07/12/26 11:41",
      " MCP servers  -",
      " Skills       off (turn on Read skills in Settings)",
      " Config       ~/.claude.json",
      " ⠋ Reading MCP servers and skills...",
      " esc home",
    ]);
    expect(draw({ overview: UNCHECKED, height: 5 }).lines()).toEqual([" Codex", " Installed  not found", " Codex is not checked in Settings.", "", " esc home"]);
    expect(draw({ height: 2 }).lines()).toEqual([" ⠋ Reading MCP servers and skills...", " esc home"]); // The hint goes last, the status line just before it.
    expect(draw({ height: 1 }).lines()).toEqual([" esc home"]);
  });

  it.each(BOUNDARY_HEIGHTS)("fills exactly %i lines, and every line fits the width, at 80, 40, 39, and 20 columns", (height) => {
    for (const width of [80, 40, 39, 20]) {
      for (const overview of [CLAUDE, UNCHECKED]) {
        const lines = draw({ height, width, overview }).lines();
        expect(lines.length, `${String(width)} x ${String(height)}`).toBe(Math.max(1, height));
        for (const line of lines) expect(cellWidth(line), `${String(width)}: ${line}`).toBeLessThanOrEqual(width);
        cleanup();
      }
    }
  });

  it("goes back on Escape, in its legacy and its kitty form, and does nothing for q, Enter, a digit, or r", async () => {
    const view = draw();
    await press(view.stdin, "q", ENTER, "1", "r", "j", ESCAPE, KITTY.escape);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledTimes(2); });
  });

  it("ignores every key while the shell has taken them in the same tick (blocked)", async () => {
    let taken = true;
    const view = draw({ blocked: () => taken });
    await press(view.stdin, ESCAPE);
    taken = false;
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
  });
});
