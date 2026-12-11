import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { BOUNDARY_HEIGHTS, KITTY, press } from "../../../../test/tui-fixtures.js";
import { AgentScreen } from "./agent-screen.js";
import type { AgentScreenProps } from "./agent-screen.js";
import { agentOverview } from "./agent-overview.js";
import type { AgentOverview, OverviewInput } from "./agent-overview.js";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import type { Account } from "../../../providers/account.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const seconds = (iso: string): number => Date.parse(iso) / 1000;
const NOW = new Date("2026-12-08T12:00:00.000Z");
const AREAS = {
  mcp: { state: "read", "claude-code": { state: "servers", servers: [] }, codex: { state: "servers", servers: [] } },
  skills: { state: "read", "claude-code": { state: "read", unreadable: false, skills: [] }, codex: { state: "read", unreadable: false, skills: [] } },
} as const satisfies Partial<OverviewInput>;
const ROWS: Record<"codex" | "claude-code", InventoryRow> = {
  codex: { provider: "codex", installed: "yes", method: "homebrew", version: "0.167.2", sessions: 3, lastUsed: "2026-12-07T11:41:00.000Z" },
  "claude-code": { provider: "claude-code", installed: "yes", method: "native", version: "2.1.400", sessions: 5, lastUsed: "2026-12-07T11:41:00.000Z" },
};
const page = (provider: "codex" | "claude-code", account: AccountResult | undefined, input: Partial<OverviewInput> = AREAS): AgentOverview => agentOverview({
  row: ROWS[provider], saved: { clis: ["claude-code", "codex"], features: ["sync", "mcp", "skills"] }, mcp: undefined, skills: undefined, ...input, account,
  accountReading: account === undefined, timeZone: "UTC", now: NOW, // No account yet: the store reads it.
});
const read = (account: Account): AccountResult => ({ state: "read", outcome: "read", account });
const CHATGPT = read({
  type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name", plan: "plus",
  limits: [{ usedPercent: 42, windowDurationMins: 300, resetsAt: seconds("2026-12-08T16:30:00Z") }, { usedPercent: 17, windowDurationMins: 10080, resetsAt: seconds("2026-12-12T09:00:00Z") }],
});
const CODEX = page("codex", CHATGPT);
const READING = page("codex", undefined);
const API_KEY = page("codex", read({ type: "kind", kind: "apiKey" }));
const FAILED = page("codex", { state: "read", outcome: "failed" });

function draw(props: Partial<AgentScreenProps> = {}) {
  const view = render(<AgentScreen overview={CODEX} height={24} width={80} onClose={vi.fn()} {...props} />);
  return { ...view, lines: (): string[] => (view.lastFrame() ?? "").split("\n") };
}

/** The Codex panel of the fixtures, as drawn at 80 columns with the label column 11 wide. */
const CODEX_PANEL = [
  "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
  "│ Installed    yes, with Homebrew                                              │",
  "│ Version      0.167.2                                                         │",
  "│ Sessions     3, last used 07/12/26 11:41                                     │",
  "│ MCP servers  0                                                               │",
  "│ Skills       0                                                               │",
  "│ Config       ~/.codex/config.toml                                            │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
];
const EMPTY_ACCOUNT = [
  "╭─ Account ────────────────────────────────────────────────────────────────────╮",
  "│ Account      -                                                               │",
  "│ Plan         -                                                               │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
];

describe("AgentScreen, the Codex account", () => {
  it("draws the CLI's panel, then Account, then Usage limits with a bar for each window, the label column shared, at 80 by 19", () => {
    expect(draw({ overview: CODEX, height: 19 }).lines()).toEqual([
      ...CODEX_PANEL,
      "╭─ Account ────────────────────────────────────────────────────────────────────╮",
      "│ Account      name@example.com (Workspace name)                               │",
      "│ Plan         Plus                                                            │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Usage limits ───────────────────────────────────────────────────────────────╮",
      "│ 5-hour       ████████░░░░░░░░░░░░  42% used, resets 16:30                    │",
      "│ Weekly       ███░░░░░░░░░░░░░░░░░  17% used, resets 12/12                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      "",
      " esc home · r refresh",
    ]);
  });

  it("draws the empty fields and one `reading` line while the read runs, and says so on the status line", () => {
    expect(draw({ overview: READING, height: 17 }).lines()).toEqual([
      ...CODEX_PANEL,
      ...EMPTY_ACCOUNT,
      "╭─ Usage limits ───────────────────────────────────────────────────────────────╮",
      "│ reading                                                                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " ⠋ Reading the Codex account and limits...",
      " esc home",
    ]);
  });

  it("draws an API-key login in the Account panel, with the plan `-` and no Usage limits panel", () => {
    expect(draw({ overview: API_KEY, height: 14 }).lines()).toEqual([
      ...CODEX_PANEL,
      "╭─ Account ────────────────────────────────────────────────────────────────────╮",
      "│ Account      API key                                                         │",
      "│ Plan         -                                                               │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home · r refresh",
    ]);
  });

  it("keeps the fields empty when the read failed, and says so on the status line, with no line at the top", () => {
    expect(draw({ overview: FAILED, height: 17 }).lines()).toEqual([
      ...CODEX_PANEL,
      ...EMPTY_ACCOUNT,
      "╭─ Usage limits ───────────────────────────────────────────────────────────────╮",
      "│ -                                                                            │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " The account and usage limits could not be read.",
      " esc home · r refresh",
    ]);
  });

  it("draws the sections in one frame, a blank line between them, when the height has no room for three, and unframed with less", () => {
    expect(draw({ overview: CODEX, height: 16 }).lines()).toEqual([
      "╭─ Codex ──────────────────────────────────────────────────────────────────────╮",
      "│ Installed    yes, with Homebrew                                              │",
      "│ Version      0.167.2                                                         │",
      "│ Sessions     3, last used 07/12/26 11:41                                     │",
      "│ MCP servers  0                                                               │",
      "│ Skills       0                                                               │",
      "│ Config       ~/.codex/config.toml                                            │",
      "│                                                                              │",
      "│ Account      name@example.com (Workspace name)                               │",
      "│ Plan         Plus                                                            │",
      "│                                                                              │",
      "│ 5-hour       ████████░░░░░░░░░░░░  42% used, resets 16:30                    │",
      "│ Weekly       ███░░░░░░░░░░░░░░░░░  17% used, resets 12/12                    │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      " esc home · r refresh",
    ]);
    expect(draw({ overview: FAILED, height: 12 }).lines()).toEqual([
      " Codex",
      " Installed    yes, with Homebrew",
      " Version      0.167.2",
      " Sessions     3, last used 07/12/26 11:41",
      " MCP servers  0",
      " Skills       0",
      " Config       ~/.codex/config.toml",
      " Account      -",
      " Plan         -",
      " -",
      " The account and usage limits could not be read.",
      " esc home · r refresh",
    ]);
    expect(draw({ overview: FAILED, height: 4 }).lines()).toEqual([" Codex", " Installed    yes, with Homebrew", " The account and usage limits could not be read.", " esc home · r refresh"]);
  });

  it("drops the bars first on a narrow terminal, then the reset times, and cuts every line to the width", () => {
    expect(draw({ overview: CODEX, width: 44, height: 19 }).lines().slice(8, 16)).toEqual([
      "╭─ Account ────────────────────────────────╮",
      "│ Account      name@example.com (Workspac… │",
      "│ Plan         Plus                        │",
      "╰──────────────────────────────────────────╯",
      "╭─ Usage limits ───────────────────────────╮",
      "│ 5-hour       42% used, resets 16:30      │",
      "│ Weekly       17% used, resets 12/12      │",
      "╰──────────────────────────────────────────╯",
    ]);
    expect(draw({ overview: FAILED, width: 30, height: 12 }).lines().slice(-2)).toEqual([" The account and usage limits…", " esc home · r refresh"]);
    expect(draw({ overview: CODEX, width: 30, height: 20 }).lines().slice(2, 15)).toEqual([
      " Installed    yes, with Home…",
      " Version      0.167.2",
      " Sessions     3, last used 0…",
      " MCP servers  0",
      " Skills       0",
      " Config       ~/.codex/confi…",
      "",
      " Account      name@example.c…",
      " Plan         Plus",
      "",
      " 5-hour       42% used",
      " Weekly       17% used",
      "",
    ]);
  });

  it.each(BOUNDARY_HEIGHTS)("fills exactly %i lines with the account panels or the failure, and every line fits the width", (height) => {
    for (const width of [80, 44, 20]) {
      for (const overview of [CODEX, API_KEY, FAILED]) { // READING has the same section sizes as FAILED.
        const lines = draw({ height, width, overview }).lines();
        expect(lines.length, `${String(width)} x ${String(height)}`).toBe(Math.max(1, height));
        for (const line of lines) expect(cellWidth(line), `${String(width)}: ${line}`).toBeLessThanOrEqual(width);
        cleanup();
      }
    }
  });
});

describe("AgentScreen, reading the account again", () => {
  it("keeps the account that was read on screen while `r` reads it again, says so on the status line, and lists `r` only when no read runs", () => {
    const refreshing = agentOverview({ row: ROWS.codex, saved: { clis: ["codex"], features: ["sync", "mcp", "skills"] }, ...AREAS, account: CHATGPT, accountReading: true, timeZone: "UTC", now: NOW });
    const lines = draw({ overview: refreshing, height: 19 }).lines();
    expect(lines.slice(0, 16)).toEqual(draw({ overview: CODEX, height: 19 }).lines().slice(0, 16));
    expect(lines.slice(-2)).toEqual([" ⠋ Reading the Codex account and limits...", " esc home"]);
  });

  it("calls `onRefresh` on r, and not while the shell has taken the keys", async () => {
    const onRefresh = vi.fn();
    const onClose = vi.fn();
    let taken = true;
    const view = draw({ onRefresh, onClose, blocked: () => taken });
    expect(view.lines().at(-1)).toBe(" esc home · r refresh");
    await press(view.stdin, "r", KITTY.escape);
    taken = false;
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(onClose).toHaveBeenCalledOnce(); }); // The page takes keys: the r written while they were taken did nothing.
    expect(onRefresh).not.toHaveBeenCalled();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(onRefresh).toHaveBeenCalledOnce(); });
  });
});

describe("AgentScreen, the Claude Code account", () => {
  const MAX = read({
    type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max",
    limits: [
      { usedPercent: 42, windowDurationMins: 300, resetsAt: seconds("2026-12-08T16:30:00Z") },
      { usedPercent: 17, windowDurationMins: 10080, resetsAt: seconds("2026-12-12T09:00:00Z") },
      { usedPercent: 81, windowDurationMins: 10080, resetsAt: seconds("2026-12-12T09:00:00Z"), model: "opus" },
      { usedPercent: 96, windowDurationMins: 10080, model: "sonnet" },
    ],
  });

  it("draws a subscription with every window, the label column of all three panels as wide as `Weekly Sonnet`", () => {
    expect(draw({ overview: page("claude-code", MAX), height: 21 }).lines()).toEqual([
      "╭─ Claude Code ────────────────────────────────────────────────────────────────╮",
      "│ Installed      yes, native installer                                         │",
      "│ Version        2.1.400                                                       │",
      "│ Sessions       5, last used 07/12/26 11:41                                   │",
      "│ MCP servers    0                                                             │",
      "│ Skills         0                                                             │",
      "│ Config         ~/.claude.json                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Account ────────────────────────────────────────────────────────────────────╮",
      "│ Account        name@example.com (Org name)                                   │",
      "│ Plan           Max                                                           │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "╭─ Usage limits ───────────────────────────────────────────────────────────────╮",
      "│ 5-hour         ████████░░░░░░░░░░░░  42% used, resets 16:30                  │",
      "│ Weekly         ███░░░░░░░░░░░░░░░░░  17% used, resets 12/12                  │",
      "│ Weekly Opus    ████████████████░░░░  81% used, resets 12/12                  │",
      "│ Weekly Sonnet  ███████████████████░  96% used                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "",
      "",
      " esc home · r refresh",
    ]);
  });

  it("names Claude Code on the status line while the read runs, after the MCP servers and skills have answered", () => {
    expect(draw({ overview: page("claude-code", undefined, {}), height: 17 }).lines().slice(-2)).toEqual([" ⠋ Reading MCP servers and skills...", " esc home"]);
    expect(draw({ overview: page("claude-code", undefined), height: 17 }).lines().slice(-2)).toEqual([" ⠋ Reading the Claude Code account and limits...", " esc home"]);
  });
});
