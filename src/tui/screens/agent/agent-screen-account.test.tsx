import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { BOUNDARY_HEIGHTS } from "../../../../test/tui-fixtures.js";
import { AgentScreen } from "./agent-screen.js";
import type { AgentScreenProps } from "./agent-screen.js";
import { agentOverview } from "./agent-overview.js";
import type { AgentOverview } from "./agent-overview.js";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const CODEX: AgentOverview = {
  title: "Codex",
  lines: [
    { field: "installed", label: "Installed", value: "yes, with Homebrew" },
    { field: "version", label: "Version", value: "0.167.2" },
    { field: "account", label: "Account", value: "name@example.com (Workspace name)" },
    { field: "plan", label: "Plan", value: "Plus" },
    { field: "limit-1", label: "5-hour", value: "42% used, resets 16:30", limit: { percent: 42, level: "low", reset: "16:30" } },
    { field: "limit-2", label: "Weekly", value: "17% used, resets 12/12", limit: { percent: 17, level: "low", reset: "12/12" } },
    { field: "sessions", label: "Sessions", value: "3, last used 07/12/26 11:41" },
    { field: "mcp", label: "MCP servers", value: "2" },
    { field: "skills", label: "Skills", value: "0" },
    { field: "config", label: "Config", value: "~/.codex/config.toml" },
  ],
};
const API_KEY: AgentOverview = { ...CODEX, lines: CODEX.lines.filter((line) => !["plan", "limit-1", "limit-2"].includes(line.field)).map((line) => (line.field === "account" ? { ...line, value: "API key" } : line)) };
const FAILED: AgentOverview = { ...CODEX, alert: "The account and usage limits could not be read.", lines: CODEX.lines.filter((line) => !["account", "plan", "limit-1", "limit-2"].includes(line.field)) };

function draw(props: Partial<AgentScreenProps> = {}) {
  const view = render(<AgentScreen overview={CODEX} height={24} width={80} onClose={vi.fn()} {...props} />);
  return { ...view, lines: (): string[] => (view.lastFrame() ?? "").split("\n") };
}

describe("AgentScreen, the Codex account", () => {
  it("draws the account, the plan, and each usage limit with its bar, at 80 by 24", () => {
    expect(draw({ overview: CODEX, height: 14 }).lines()).toEqual([
      "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, with Homebrew                                              │",
      "│ Version      0.167.2                                                         │",
      "│ Account      name@example.com (Workspace name)                               │",
      "│ Plan         Plus                                                            │",
      "│ 5-hour       ████████░░░░░░░░░░░░  42% used, resets 16:30                    │",
      "│ Weekly       ███░░░░░░░░░░░░░░░░░  17% used, resets 12/12                    │",
      "│ Sessions     3, last used 07/12/26 11:41                                     │",
      "│ MCP servers  2                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.codex/config.toml                                            │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home",
    ]);
  });

  it("draws an API-key login as one Account row, with no plan, no limit, and no alert", () => {
    expect(draw({ overview: API_KEY, height: 10 }).lines()).toEqual([
      "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, with Homebrew                                              │",
      "│ Version      0.167.2                                                         │",
      "│ Account      API key                                                         │",
      "│ Sessions     3, last used 07/12/26 11:41                                     │",
      "│ MCP servers  2                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.codex/config.toml                                            │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " esc home",
    ]);
  });

  it("draws the one alert line above the panel when the read failed, and the other rows as usual", () => {
    expect(draw({ overview: FAILED, height: 10 }).lines()).toEqual([
      " The account and usage limits could not be read.",
      "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, with Homebrew                                              │",
      "│ Version      0.167.2                                                         │",
      "│ Sessions     3, last used 07/12/26 11:41                                     │",
      "│ MCP servers  2                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.codex/config.toml                                            │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " esc home",
    ]);
  });

  it("drops the bars first on a narrow terminal, then the reset times, and cuts every line to the width", () => {
    expect(draw({ overview: CODEX, width: 44, height: 14 }).lines()).toEqual([
      "╭─ Codex ──────────────────────────────────╮",
      "│ Installed    yes, with Homebrew          │",
      "│ Version      0.167.2                     │",
      "│ Account      name@example.com (Workspac… │",
      "│ Plan         Plus                        │",
      "│ 5-hour       42% used, resets 16:30      │",
      "│ Weekly       17% used, resets 12/12      │",
      "│ Sessions     3, last used 07/12/26 11:41 │",
      "│ MCP servers  2                           │",
      "│ Skills       0                           │",
      "│ Config       ~/.codex/config.toml        │",
      "╰──────────────────────────────────────────╯",
      "",
      " esc home",
    ]);
    expect(draw({ overview: FAILED, width: 30, height: 10 }).lines().slice(0, 3)).toEqual([" The account and usage limit…", " Codex", ""]);
    expect(draw({ overview: CODEX, width: 30, height: 14 }).lines().slice(2, 8)).toEqual([
      " Installed    yes, with Home…",
      " Version      0.167.2",
      " Account      name@example.c…",
      " Plan         Plus",
      " 5-hour       42% used",
      " Weekly       17% used",
    ]);
  });

  it("keeps the alert and drops the frame first on a short terminal", () => {
    expect(draw({ overview: FAILED, height: 4 }).lines()).toEqual([" The account and usage limits could not be read.", " Codex", " Installed    yes, with Homebrew", " esc home"]);
  });

  it.each(BOUNDARY_HEIGHTS)("fills exactly %i lines with the account rows or the alert, and every line fits the width", (height) => {
    for (const width of [80, 44, 20]) {
      for (const overview of [CODEX, API_KEY, FAILED]) {
        const lines = draw({ height, width, overview }).lines();
        expect(lines.length, `${String(width)} x ${String(height)}`).toBe(Math.max(1, height));
        for (const line of lines) expect(cellWidth(line), `${String(width)}: ${line}`).toBeLessThanOrEqual(width);
        cleanup();
      }
    }
  });
});

describe("AgentScreen, the Claude Code account", () => {
  const seconds = (iso: string): number => Date.parse(iso) / 1000;
  const claude = (account: AccountResult): AgentOverview => agentOverview({
    row: { provider: "claude-code", installed: "yes", method: "native", version: "2.1.400", sessions: 5, lastUsed: "2026-12-07T11:41:00.000Z" },
    saved: { clis: ["claude-code"], features: ["sync", "mcp", "skills"] },
    mcp: { state: "read", "claude-code": { state: "servers", servers: [] }, codex: { state: "off" } },
    skills: { state: "read", "claude-code": { state: "read", unreadable: false, skills: [] }, codex: { state: "off" } },
    account, timeZone: "UTC", now: new Date("2026-12-08T12:00:00.000Z"),
  });

  it("draws a subscription with every window through the same rows, the label column as wide as `Weekly Sonnet`", () => {
    const overview = claude({
      state: "read", outcome: "read",
      account: {
        type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max",
        limits: [
          { usedPercent: 42, windowDurationMins: 300, resetsAt: seconds("2026-12-08T16:30:00Z") },
          { usedPercent: 17, windowDurationMins: 10080, resetsAt: seconds("2026-12-12T09:00:00Z") },
          { usedPercent: 81, windowDurationMins: 10080, resetsAt: seconds("2026-12-12T09:00:00Z"), model: "opus" },
          { usedPercent: 96, windowDurationMins: 10080, model: "sonnet" },
        ],
      },
    });
    expect(draw({ overview, height: 16 }).lines()).toEqual([
      "╭─ Claude Code ────────────────────────────────────────────────────────────────╮",
      "│ Installed      yes, native installer                                         │",
      "│ Version        2.1.400                                                       │",
      "│ Account        name@example.com (Org name)                                   │",
      "│ Plan           Max                                                           │",
      "│ 5-hour         ████████░░░░░░░░░░░░  42% used, resets 16:30                  │",
      "│ Weekly         ███░░░░░░░░░░░░░░░░░  17% used, resets 12/12                  │",
      "│ Weekly Opus    ████████████████░░░░  81% used, resets 12/12                  │",
      "│ Weekly Sonnet  ███████████████████░  96% used                                │",
      "│ Sessions       5, last used 07/12/26 11:41                                   │",
      "│ MCP servers    0                                                             │",
      "│ Skills         0                                                             │",
      "│ Config         ~/.claude.json                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home",
    ]);
  });

  it("draws an API key as one Account row, with no plan, no limit, and no alert", () => {
    expect(draw({ overview: claude({ state: "read", outcome: "read", account: { type: "kind", kind: "apiKey" } }), height: 11 }).lines()).toEqual([
      "╭─ Claude Code ────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, native installer                                           │",
      "│ Version      2.1.400                                                         │",
      "│ Account      API key                                                         │",
      "│ Sessions     5, last used 07/12/26 11:41                                     │",
      "│ MCP servers  0                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.claude.json                                                  │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home",
    ]);
  });

  it("draws the one alert line above the panel when the read failed", () => {
    expect(draw({ overview: claude({ state: "read", outcome: "failed" }), height: 11 }).lines()).toEqual([
      " The account and usage limits could not be read.",
      "╭─ Claude Code ────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, native installer                                           │",
      "│ Version      2.1.400                                                         │",
      "│ Sessions     5, last used 07/12/26 11:41                                     │",
      "│ MCP servers  0                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.claude.json                                                  │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home",
    ]);
  });
});
