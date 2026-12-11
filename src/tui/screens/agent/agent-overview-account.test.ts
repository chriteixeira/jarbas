import { describe, expect, it } from "vitest";
import type { SetupChoice } from "../../../config/setup.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import type { Account } from "../../../providers/account.js";
import { agentOverview, windowLabel } from "./agent-overview.js";
import type { AgentOverview, OverviewInput, SectionKey } from "./agent-overview.js";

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

const overview = (input: Partial<OverviewInput> = {}): AgentOverview =>
  agentOverview({ row: CODEX, saved: ALL, mcp: undefined, skills: undefined, account: read(CHATGPT), timeZone: "UTC", now: NOW, ...input });
/** The lines of one panel as label and value pairs, or undefined when the page has no such panel. */
const panel = (shown: AgentOverview, key: SectionKey): [string, string][] | undefined => shown.sections.find((section) => section.key === key)?.lines.map((line) => [line.label, line.value]);
const accountPairs = (shown: AgentOverview) => panel(shown, "account");
const limitPairs = (shown: AgentOverview) => panel(shown, "limits");
const DASHES: [string, string][] = [["Account", "-"], ["Plan", "-"]];
const FAILED: AccountResult = { state: "read", outcome: "failed" };
const FAILED_STATUS = { text: "The account and usage limits could not be read.", busy: false };
/** The overview with the MCP servers and skills read, so only the account can be pending. */
const READ_AREAS: Partial<OverviewInput> = {
  mcp: { state: "read", "claude-code": { state: "no-file" }, codex: { state: "no-file" } },
  skills: { state: "read", "claude-code": { state: "read", unreadable: false, skills: [] }, codex: { state: "read", unreadable: false, skills: [] } },
};

describe("agentOverview, the Codex account", () => {
  it("has three panels: the CLI's own, Account (the account and the plan), and Usage limits (each window: a reset today as a time, another day as a date)", () => {
    const shown = overview(READ_AREAS);
    expect(shown.status).toBeUndefined();
    expect(shown.sections.map((section) => [section.key, section.title])).toEqual([["cli", "Codex"], ["account", "Account"], ["limits", "Usage limits"]]);
    expect(panel(shown, "cli")?.map(([label]) => label)).toEqual(["Installed", "Version", "Sessions", "MCP servers", "Skills", "Config"]);
    expect(accountPairs(shown)).toEqual([["Account", "name@example.com (Workspace name)"], ["Plan", "Plus"]]);
    expect(limitPairs(shown)).toEqual([["5-hour", "42% used, resets 16:30"], ["Weekly", "17% used, resets 12/12"]]);
    expect(shown.sections[2]?.lines.map((line) => line.limit)).toEqual([{ percent: 42, level: "low", reset: "16:30" }, { percent: 17, level: "low", reset: "12/12" }]);
  });

  it.each<[string, Partial<Subscription>, string]>([
    ["the email alone", { organization: undefined }, "name@example.com"],
    ["the workspace alone", { email: undefined }, "(Workspace name)"],
    ["ChatGPT with neither", { email: undefined, organization: undefined }, "ChatGPT"],
  ])("shows %s", (_name, change, value) => {
    expect(accountPairs(overview({ account: read({ ...CHATGPT, ...change }) }))?.[0]).toEqual(["Account", value]);
  });

  it("writes the plan with a capital first letter, as it comes otherwise, and a dim `-` when there is none", () => {
    for (const [plan, shown] of [["free", "Free"], ["prolite", "Prolite"], ["self_serve_business_usage_based", "Self_serve_business_usage_based"], ["Team", "Team"]] as const) {
      expect(accountPairs(overview({ account: read({ ...CHATGPT, plan }) }))?.[1], plan).toEqual(["Plan", shown]);
    }
    const none = overview({ account: read({ ...CHATGPT, plan: undefined }) });
    expect(none.sections[1]?.lines[1]).toEqual({ field: "plan", label: "Plan", value: "-", dim: true });
    expect(limitPairs(none)?.map(([label]) => label)).toEqual(["5-hour", "Weekly"]);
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
    expect(limitPairs(unnamed)).toEqual([["Limit 1", "5% used"], ["Limit 2", "6% used"]]);
  });

  it("shows a single window when Codex gave only one", () => {
    expect(limitPairs(overview({ account: read({ ...CHATGPT, limits: [{ usedPercent: 99, windowDurationMins: 10080 }] }) }))).toEqual([["Weekly", "99% used"]]);
  });

  it("shows `API key` (and the other logins with no plan limits) with the plan `-`, no Usage limits panel, and no status", () => {
    for (const [kind, value] of [["apiKey", "API key"], ["amazonBedrock", "Amazon Bedrock"], ["googleCloud", "Google Cloud"]] as const) {
      const shown = overview({ ...READ_AREAS, account: read({ type: "kind", kind }) });
      expect(accountPairs(shown), kind).toEqual([["Account", value], ["Plan", "-"]]);
      expect(limitPairs(shown), kind).toBeUndefined();
      expect(shown.status, kind).toBeUndefined();
    }
  });

  it("shows the account and the plan, and one dim `-` line in the Usage limits panel, quietly, when Codex reported no usable limit", () => {
    for (const limits of [undefined, []]) {
      const shown = overview({ ...READ_AREAS, account: read({ ...CHATGPT, limits }) });
      expect(accountPairs(shown)).toEqual([["Account", "name@example.com (Workspace name)"], ["Plan", "Plus"]]);
      expect(shown.sections[2]?.lines).toEqual([{ field: "limits", label: "", value: "-", dim: true }]);
      expect(shown.status).toBeUndefined();
    }
  });

  it("shows `-` for an account type this version does not know, with no Usage limits panel, quietly", () => {
    const shown = overview({ ...READ_AREAS, account: read({ type: "other" }) });
    expect(accountPairs(shown)).toEqual(DASHES);
    expect(limitPairs(shown)).toBeUndefined();
    expect(shown.status).toBeUndefined();
  });

  it("draws the Account and Plan fields empty (dim `-`) and the Usage limits panel as one dim `reading` line while the read runs, and says so", () => {
    const shown = overview({ ...READ_AREAS, account: undefined });
    expect(shown.sections[1]?.lines).toEqual([{ field: "account", label: "Account", value: "-", dim: true }, { field: "plan", label: "Plan", value: "-", dim: true }]);
    expect(shown.sections[2]?.lines).toEqual([{ field: "limits", label: "", value: "reading", dim: true }]);
    expect(shown.status).toEqual({ text: "Reading the Codex account and limits...", busy: true });
  });

  it("says first what is pending first: the installation, then the MCP servers and skills, then the account", () => {
    const detecting = { ...CODEX, installed: "", method: undefined };
    expect(overview({ row: detecting, account: undefined }).status?.text).toBe("Checking the installation...");
    expect(overview({ account: undefined }).status?.text).toBe("Reading MCP servers and skills...");
    expect(overview({ ...READ_AREAS, account: undefined }).status?.text).toBe("Reading the Codex account and limits...");
  });

  it("keeps the fields `-` when the read failed, and says so on the status line in place of a spinner, even while another read still runs", () => {
    const shown = overview({ ...READ_AREAS, account: FAILED });
    expect(accountPairs(shown)).toEqual(DASHES);
    expect(limitPairs(shown)).toEqual([["", "-"]]);
    expect(panel(shown, "cli")?.map(([label]) => label)).toEqual(["Installed", "Version", "Sessions", "MCP servers", "Skills", "Config"]);
    expect(shown.status).toEqual(FAILED_STATUS);
    expect(overview({ account: FAILED }).status).toEqual(FAILED_STATUS); // The MCP servers and skills are still being read.
  });

  it("keeps the numbers read before when a refresh failed, and says when in red, with no provider text; a read of this CLI again shows its spinner instead", () => {
    const times = { accountReadAt: "2026-12-08T10:05:00.000Z", accountFailedAt: "2026-12-08T11:40:00.000Z" };
    const shown = overview({ ...READ_AREAS, ...times });
    expect(limitPairs(shown)).toEqual([["5-hour", "42% used, resets 16:30"], ["Weekly", "17% used, resets 12/12"]]);
    expect(shown.status).toEqual({ text: "Refresh failed at 11:40. Showing the numbers read at 10:05.", busy: false });
    expect(shown.refresh).toBe(true);
    expect(overview({ ...READ_AREAS, ...times, accountReading: true }).status).toEqual({ text: "Reading the Codex account and limits...", busy: true });
    expect(overview({ ...READ_AREAS, accountReadAt: times.accountReadAt }).status).toBeUndefined(); // No failure noted: the store cleared it.
  });

  it("shows no account panel and nothing on the status line when the read found Codex not checked after all (the config changed since)", () => {
    const shown = overview({ ...READ_AREAS, account: { state: "not-checked" } });
    expect(shown.sections.map((section) => section.key)).toEqual(["cli"]);
    expect(shown.status).toBeUndefined();
  });

  it("decides from the saved setup before any result: no account panel for another CLI, a Codex that is not checked, or no saved setup", () => {
    const cases: [string, Partial<OverviewInput>][] = [
      ["OpenCode", { row: { ...CODEX, provider: "opencode" } }],
      ["Claude Code not checked", { row: { ...CODEX, provider: "claude-code" }, saved: { clis: ["codex"], features: ALL.features } }],
      ["Codex not checked", { saved: { clis: ["claude-code"], features: ALL.features } }],
      ["no saved setup", { saved: undefined }],
    ];
    for (const [name, input] of cases) {
      for (const account of [read(CHATGPT), FAILED, undefined]) {
        const shown = overview({ ...input, account });
        expect(shown.sections.map((section) => section.key), name).toEqual(["cli"]);
        expect(JSON.stringify(shown), name).not.toMatch(/example\.com|Workspace|Plus|5-hour|Account|could not be read|account and limits/);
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
  const claude = (input: Partial<OverviewInput> = {}): AgentOverview => overview({ ...READ_AREAS, row: CLAUDE_ROW, account: read(MAX), ...input });

  it("shows the account, the plan, and every window through the same panels as Codex: `5-hour`, `Weekly`, `Weekly Opus`, `Weekly Sonnet`", () => {
    const shown = claude();
    expect(shown.status).toBeUndefined();
    expect(accountPairs(shown)).toEqual([["Account", "name@example.com (Org name)"], ["Plan", "Max"]]);
    expect(limitPairs(shown)).toEqual([["5-hour", "42% used, resets 16:30"], ["Weekly", "17% used, resets 12/12"], ["Weekly Opus", "81% used, resets 12/12"], ["Weekly Sonnet", "96% used"]]);
    const lines = shown.sections.flatMap((section) => section.lines);
    expect(lines.filter((line) => line.limit !== undefined).map((line) => [line.field, line.limit?.level])).toEqual([["limit-1", "low"], ["limit-2", "low"], ["limit-3", "high"], ["limit-4", "critical"]]);
    expect(new Set(lines.map((line) => line.field)).size).toBe(lines.length); // Each line has its own key.
  });

  it("names a subscription with no email or organisation `Claude account`", () => {
    expect(accountPairs(claude({ account: read({ ...MAX, email: undefined, organization: undefined }) }))?.[0]).toEqual(["Account", "Claude account"]);
  });

  it("shows the logins with no plan limits by kind, or by email, with the plan `-`, no Usage limits panel, and no status", () => {
    const cases: [Account, [string, string][], [string, string][] | undefined][] = [
      [{ type: "kind", kind: "apiKey" }, [["Account", "API key"], ["Plan", "-"]], undefined],
      [{ type: "kind", kind: "amazonBedrock" }, [["Account", "Amazon Bedrock"], ["Plan", "-"]], undefined],
      [{ type: "kind", kind: "googleVertex" }, [["Account", "Google Vertex AI"], ["Plan", "-"]], undefined],
      [{ type: "other", email: "name@example.com" }, [["Account", "name@example.com"], ["Plan", "-"]], undefined],
      [{ type: "other" }, DASHES, undefined],
      [{ ...MAX, limits: undefined }, [["Account", "name@example.com (Org name)"], ["Plan", "Max"]], [["", "-"]]],
    ];
    for (const [account, expected, limits] of cases) {
      const shown = claude({ account: read(account) });
      expect(accountPairs(shown), JSON.stringify(account)).toEqual(expected);
      expect(limitPairs(shown), JSON.stringify(account)).toEqual(limits);
      expect(shown.status, JSON.stringify(account)).toBeUndefined();
    }
  });

  it("keeps the fields `-` and says the read failed on the status line", () => {
    const shown = claude({ account: FAILED });
    expect(accountPairs(shown)).toEqual(DASHES);
    expect(shown.status).toEqual(FAILED_STATUS);
  });

  it("names Claude Code on the status line while the read runs", () => {
    const shown = claude({ account: undefined });
    expect(accountPairs(shown)).toEqual(DASHES);
    expect(limitPairs(shown)).toEqual([["", "reading"]]);
    expect(shown.status).toEqual({ text: "Reading the Claude Code account and limits...", busy: true });
  });
});

describe("agentOverview, the account from the store while it is read again", () => {
  const READING_STATUS = { text: "Reading the Codex account and limits...", busy: true };

  it("keeps an account that was read while it is read again, says so on the status line, and has no `r` until that read ends", () => {
    const again = overview({ ...READ_AREAS, accountReading: true });
    expect(accountPairs(again)).toEqual(accountPairs(overview(READ_AREAS)));
    expect(limitPairs(again)).toEqual(limitPairs(overview(READ_AREAS)));
    expect(again.status).toEqual(READING_STATUS);
    expect(again.refresh).toBe(false);
    expect(overview(READ_AREAS).refresh).toBe(true);
  });

  it("shows `reading` in place of a failure, a `not-checked`, or nothing while the CLI is read, and the failure once that read has ended", () => {
    for (const account of [FAILED, { state: "not-checked" } as const, undefined]) {
      const again = overview({ ...READ_AREAS, account, accountReading: true });
      expect(accountPairs(again), JSON.stringify(account)).toEqual(DASHES);
      expect(limitPairs(again), JSON.stringify(account)).toEqual([["", "reading"]]);
      expect(again.status, JSON.stringify(account)).toEqual(READING_STATUS);
    }
    const failed = overview({ ...READ_AREAS, account: FAILED });
    expect(failed.status).toEqual(FAILED_STATUS);
    expect(failed.refresh).toBe(true);
  });

  it("has no `r` while another CLI's account is read (the store ignores `r` then), and no spinner or `reading` for this one", () => {
    const busy = overview({ ...READ_AREAS, accountsBusy: true });
    expect(busy.refresh).toBe(false);
    expect(busy.status).toBeUndefined();
    expect(accountPairs(busy)).toEqual(accountPairs(overview(READ_AREAS)));
    expect(overview({ ...READ_AREAS, accountsBusy: false }).refresh).toBe(true);
  });

  it("has no `r` without the account panels: a CLI that is not checked, OpenCode, or an account the setup refused at read time", () => {
    expect(overview({ saved: { clis: ["claude-code"], features: ALL.features } }).refresh).toBe(false);
    expect(overview({ row: { ...CODEX, provider: "opencode" } }).refresh).toBe(false);
    expect(overview({ account: { state: "not-checked" } }).refresh).toBe(false);
  });
});
