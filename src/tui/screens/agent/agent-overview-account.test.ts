import { describe, expect, it } from "vitest";
import type { SetupChoice } from "../../../config/setup.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import type { Account } from "../../../providers/account.js";
import { agentOverview, limitLevel, resetText, windowLabel } from "./agent-overview.js";
import type { AgentOverview, OverviewInput } from "./agent-overview.js";

const ALL: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills"] };
const CODEX: InventoryRow = { provider: "codex", installed: "yes", method: "homebrew", version: "0.167.2", sessions: 3, lastUsed: "2026-12-07T11:41:00.000Z" };
const NOW = new Date("2026-12-08T12:00:00.000Z");
const seconds = (iso: string): number => Date.parse(iso) / 1000;
const TODAY_1630 = seconds("2026-12-08T16:30:00.000Z");
const DEC_12 = seconds("2026-12-12T09:00:00.000Z");

type Subscription = Extract<Account, { type: "subscription" }>;
const CHATGPT: Subscription = {
  type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name", plan: "plus",
  limits: [{ usedPercent: 42, windowDurationMins: 300, resetsAt: TODAY_1630 }, { usedPercent: 17, windowDurationMins: 10080, resetsAt: DEC_12 }],
};
const read = (account: Account): AccountResult => ({ state: "read", outcome: "read", account });

const pairs = (shown: AgentOverview): [string, string][] => shown.lines.map((line) => [line.label, line.value]);
const overview = (input: Partial<OverviewInput> = {}): AgentOverview =>
  agentOverview({ row: CODEX, saved: ALL, mcp: undefined, skills: undefined, account: read(CHATGPT), timeZone: "UTC", now: NOW, ...input });
/** The account part only: the lines between Version and Sessions. */
const accountPairs = (shown: AgentOverview): [string, string][] => {
  const all = pairs(shown);
  return all.slice(all.findIndex(([label]) => label === "Version") + 1, all.findIndex(([label]) => label === "Sessions"));
};

describe("agentOverview, the Codex account", () => {
  it("shows the account, the plan, and both usage limits after Version and before Sessions: a reset today as a time, another day as a date", () => {
    const shown = overview();
    expect(shown.alert).toBeUndefined();
    expect(pairs(shown).slice(0, 7)).toEqual([
      ["Installed", "yes, with Homebrew"], ["Version", "0.167.2"],
      ["Account", "name@example.com (Workspace name)"], ["Plan", "Plus"],
      ["5-hour", "42% used, resets 16:30"], ["Weekly", "17% used, resets 12/12"],
      ["Sessions", "3, last used 07/12/26 11:41"],
    ]);
    expect(shown.lines.slice(4, 6).map((line) => line.limit)).toEqual([{ percent: 42, level: "low", reset: "16:30" }, { percent: 17, level: "low", reset: "12/12" }]);
  });

  it("shows the reset in the app's time zone, so the same moment can be today in one zone and tomorrow in another", () => {
    const late = seconds("2026-12-08T23:30:00.000Z");
    expect(resetText(late, NOW, "UTC")).toBe("23:30");
    expect(resetText(late, NOW, "Asia/Tokyo")).toBe("09/12"); // 08:30 on the 9th there, and now is 21:00 on the 8th.
    expect(resetText(undefined, NOW, "UTC")).toBeUndefined();
    expect(resetText(9e15, NOW, "UTC")).toBeUndefined(); // Beyond what a date can hold.
  });

  it.each<[string, Partial<Subscription>, string]>([
    ["the email alone", { organization: undefined }, "name@example.com"],
    ["the workspace alone", { email: undefined }, "(Workspace name)"],
    ["ChatGPT with neither", { email: undefined, organization: undefined }, "ChatGPT"],
  ])("shows %s", (_name, change, value) => {
    expect(accountPairs(overview({ account: read({ ...CHATGPT, ...change }) }))[0]).toEqual(["Account", value]);
  });

  it("writes the plan with a capital first letter, as it comes otherwise, and leaves the row out when there is none", () => {
    for (const [plan, shown] of [["free", "Free"], ["prolite", "Prolite"], ["self_serve_business_usage_based", "Self_serve_business_usage_based"], ["Team", "Team"]] as const) {
      expect(accountPairs(overview({ account: read({ ...CHATGPT, plan }) }))[1], plan).toEqual(["Plan", shown]);
    }
    expect(accountPairs(overview({ account: read({ ...CHATGPT, plan: undefined }) })).map(([label]) => label)).toEqual(["Account", "5-hour", "Weekly"]);
  });

  it("names the windows by their length, and by their position when there is none", () => {
    expect(windowLabel(300, 1)).toBe("5-hour");
    expect(windowLabel(10080, 2)).toBe("Weekly");
    expect(windowLabel(60, 1)).toBe("1-hour");
    expect(windowLabel(1440, 1)).toBe("1-day");
    expect(windowLabel(43200, 2)).toBe("30-day");
    expect(windowLabel(90, 1)).toBe("Limit 1"); // Not whole hours.
    expect(windowLabel(undefined, 1)).toBe("Limit 1");
    expect(windowLabel(undefined, 2)).toBe("Limit 2");
    const unnamed = overview({ account: read({ ...CHATGPT, limits: [{ usedPercent: 5 }, { usedPercent: 6 }] }) });
    expect(accountPairs(unnamed).slice(2)).toEqual([["Limit 1", "5% used"], ["Limit 2", "6% used"]]);
  });

  it("colours the bar by how full it is: green below 80%, amber from 80%, red from 95%", () => {
    expect([0, 79, 80, 94, 95, 100].map(limitLevel)).toEqual(["low", "low", "high", "high", "critical", "critical"]);
  });

  it("shows a single window when Codex gave only one", () => {
    expect(accountPairs(overview({ account: read({ ...CHATGPT, limits: [{ usedPercent: 99, windowDurationMins: 10080 }] }) })).slice(2)).toEqual([["Weekly", "99% used"]]);
  });

  it("shows `API key` (and the other logins with no plan limits) with no plan, no limit, and no alert", () => {
    for (const [kind, value] of [["apiKey", "API key"], ["amazonBedrock", "Amazon Bedrock"], ["googleCloud", "Google Cloud"]] as const) {
      const shown = overview({ account: read({ type: "kind", kind }) });
      expect(accountPairs(shown), kind).toEqual([["Account", value]]);
      expect(shown.alert, kind).toBeUndefined();
    }
  });

  it("shows the account and the plan and no limit row, quietly, when Codex reported no usable limit", () => {
    const shown = overview({ account: read({ ...CHATGPT, limits: undefined }) });
    expect(accountPairs(shown)).toEqual([["Account", "name@example.com (Workspace name)"], ["Plan", "Plus"]]);
    expect(shown.alert).toBeUndefined();
  });

  it("shows nothing, quietly, for an account type this version does not know", () => {
    const shown = overview({ account: read({ type: "other" }) });
    expect(accountPairs(shown)).toEqual([]);
    expect(shown.alert).toBeUndefined();
  });

  it("says `reading` in one Account row while the read runs", () => {
    expect(accountPairs(overview({ account: undefined }))).toEqual([["Account", "reading"]]);
  });

  it("has the one fixed alert, and no account row, when the read failed; every other row shows as usual", () => {
    const shown = overview({ account: { state: "read", outcome: "failed" } });
    expect(shown.alert).toBe("The account and usage limits could not be read.");
    expect(pairs(shown).map(([label]) => label)).toEqual(["Installed", "Version", "Sessions", "MCP servers", "Skills", "Config"]);
  });

  it("shows nothing when the read found Codex not checked after all (the config changed since)", () => {
    const shown = overview({ account: { state: "not-checked" } });
    expect(accountPairs(shown)).toEqual([]);
    expect(shown.alert).toBeUndefined();
  });

  it("decides from the saved setup before any result: no account part for another CLI, a Codex that is not checked, or no saved setup", () => {
    const failed: AccountResult = { state: "read", outcome: "failed" };
    const cases: [string, Partial<OverviewInput>][] = [
      ["OpenCode", { row: { ...CODEX, provider: "opencode" } }],
      ["Claude Code not checked", { row: { ...CODEX, provider: "claude-code" }, saved: { clis: ["codex"], features: ALL.features } }],
      ["Codex not checked", { saved: { clis: ["claude-code"], features: ALL.features } }],
      ["no saved setup", { saved: undefined }],
    ];
    for (const [name, input] of cases) {
      for (const account of [read(CHATGPT), failed]) {
        const shown = overview({ ...input, account });
        expect(JSON.stringify(shown), name).not.toMatch(/example\.com|Workspace|Plus|5-hour|Account/);
        expect(shown.alert, name).toBeUndefined();
      }
    }
  });
});

describe("agentOverview, the Claude Code account", () => {
  const CLAUDE_ROW: InventoryRow = { provider: "claude-code", installed: "yes", method: "native", version: "2.1.400", sessions: 5, lastUsed: "2026-12-07T11:41:00.000Z" };
  const MAX: Subscription = {
    type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max",
    limits: [
      { usedPercent: 42, windowDurationMins: 300, resetsAt: TODAY_1630 },
      { usedPercent: 17, windowDurationMins: 10080, resetsAt: DEC_12 },
      { usedPercent: 81, windowDurationMins: 10080, resetsAt: DEC_12, model: "opus" },
      { usedPercent: 96, windowDurationMins: 10080, model: "sonnet" },
    ],
  };
  const claude = (input: Partial<OverviewInput> = {}): AgentOverview => overview({ row: CLAUDE_ROW, account: read(MAX), ...input });

  it("shows the account, the plan, and every window through the same rows as Codex: `5-hour`, `Weekly`, `Weekly Opus`, `Weekly Sonnet`", () => {
    const shown = claude();
    expect(shown.alert).toBeUndefined();
    expect(accountPairs(shown)).toEqual([
      ["Account", "name@example.com (Org name)"], ["Plan", "Max"],
      ["5-hour", "42% used, resets 16:30"], ["Weekly", "17% used, resets 12/12"], ["Weekly Opus", "81% used, resets 12/12"], ["Weekly Sonnet", "96% used"],
    ]);
    expect(shown.lines.filter((line) => line.limit !== undefined).map((line) => [line.field, line.limit?.level])).toEqual([["limit-1", "low"], ["limit-2", "low"], ["limit-3", "high"], ["limit-4", "critical"]]);
    expect(new Set(shown.lines.map((line) => line.field)).size).toBe(shown.lines.length); // Each line has its own key.
  });

  it("names a subscription with no email or organisation `Claude account`", () => {
    expect(accountPairs(claude({ account: read({ ...MAX, email: undefined, organization: undefined }) }))[0]).toEqual(["Account", "Claude account"]);
  });

  it("shows the logins with no plan limits by kind, or by email, with no plan, no limit, and no alert", () => {
    const cases: [Account, [string, string][]][] = [
      [{ type: "kind", kind: "apiKey" }, [["Account", "API key"]]],
      [{ type: "kind", kind: "amazonBedrock" }, [["Account", "Amazon Bedrock"]]],
      [{ type: "kind", kind: "googleVertex" }, [["Account", "Google Vertex AI"]]],
      [{ type: "other", email: "name@example.com" }, [["Account", "name@example.com"]]],
      [{ type: "other" }, []],
      [{ ...MAX, limits: undefined }, [["Account", "name@example.com (Org name)"], ["Plan", "Max"]]],
    ];
    for (const [account, expected] of cases) {
      const shown = claude({ account: read(account) });
      expect(accountPairs(shown), JSON.stringify(account)).toEqual(expected);
      expect(shown.alert, JSON.stringify(account)).toBeUndefined();
    }
  });

  it("has the one fixed alert, and no account row, when the read failed", () => {
    const shown = claude({ account: { state: "read", outcome: "failed" } });
    expect(shown.alert).toBe("The account and usage limits could not be read.");
    expect(pairs(shown).map(([label]) => label)).toEqual(["Installed", "Version", "Sessions", "MCP servers", "Skills", "Config"]);
  });

  it("says `reading` while the read runs", () => {
    expect(accountPairs(claude({ account: undefined }))).toEqual([["Account", "reading"]]);
  });
});
