import type { Provider } from "../../../catalog/catalog.js";
import { allows, defaultSetup } from "../../../config/setup.js";
import type { Setup, SetupChoice } from "../../../config/setup.js";
import type { AreaKey, InventoryRow } from "../../../inventory/rows.js";
import { MCP_PROVIDERS } from "../../../inventory/mcp/mcp-read.js";
import type { McpResult } from "../../../inventory/mcp/mcp-read.js";
import type { McpProvider } from "../../../inventory/mcp/mcp-entries.js";
import { MCP_TEXTS, mergeServers } from "../../../inventory/mcp/mcp-view.js";
import { SKILLS_PROVIDERS } from "../../../inventory/skills/skills-read.js";
import type { SkillsProvider, SkillsResult } from "../../../inventory/skills/skills-read.js";
import { SKILLS_TEXTS, mergeSkills } from "../../../inventory/skills/skills-view.js";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import { hasAccountReader } from "../../../providers/account.js";
import type { Account, UsageWindow } from "../../../providers/account.js";
import { DATE_WIDTH, formatDate, formatTime } from "../../lib/date.js";
import { cliName } from "../../lib/row.js";
import { printable } from "../../../text.js";
import { OVERVIEW_TEXTS } from "./agent-texts.js";

/** The field of a usage window: `limit-1` for the first one shown, and so on. Each is its own field, so each line has its own key. */
export type LimitField = `limit-${string}`;

/**
 * The fields of an overview, in the order they are drawn. `account`, `plan`, and the usage windows (`limit-1`, `limit-2`, ...) are Claude Code's and
 * Codex's, read each time their overview opens when that CLI is checked in Settings (the `account` action of `allows`), and kept only while it is open.
 */
export type OverviewField = "installed" | "version" | "account" | "plan" | LimitField | "sessions" | "mcp" | "skills" | "config";

/** How full a usage limit is, for the colour of its bar: below 80%, from 80%, and from 95%. The percent is always written next to it. */
export type LimitLevel = "low" | "high" | "critical";

/** The parts of a usage limit line, so the layout can drop the bar first and then the reset time when the width is short. */
export interface LimitParts {
  /** Rounded, 0..100. */
  percent: number;
  level: LimitLevel;
  /** The reset time or date, already formatted, when the CLI gave one. */
  reset?: string;
}

/**
 * One line of the overview: a label and its value, both fixed texts or numbers, or the account's email, organisation, and plan, which passed the
 * visible-text check. Never a path but the fixed config file names. A usage limit also carries its parts (`limit`): `value` is then its full text.
 */
export interface OverviewLine {
  field: OverviewField;
  label: string;
  value: string;
  limit?: LimitParts;
}

/**
 * What the overview page draws: its title (the CLI's full name), its lines, the one note of a CLI that is not checked in Settings, and the one alert
 * line of an account read that failed (drawn at the top, in red).
 */
export interface AgentOverview {
  title: string;
  lines: OverviewLine[];
  note?: string;
  alert?: string;
}

/** What the overview is built from: the agent's row of the Home table, the saved setup, and the results of the reads its page started. */
export interface OverviewInput {
  row: InventoryRow;
  saved: SetupChoice | undefined;
  mcp: McpResult | undefined;
  skills: SkillsResult | undefined;
  /** The account read, which only Claude Code's and Codex's overviews start. */
  account?: AccountResult;
  /** Time zone of the last-used date and the reset times. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** The moment the page is drawn, to show a reset time today as a time and another as a date. Defaults to now; tests pass one. */
  now?: Date;
}

/** The saved choice as the one rule (`allows`) reads it. No saved choice allows nothing. */
function setupOf(saved: SetupChoice | undefined): Setup {
  return saved === undefined ? defaultSetup() : { saved: true, clis: saved.clis, features: saved.features };
}

const hasMcp = (provider: Provider): provider is McpProvider => (MCP_PROVIDERS as readonly Provider[]).includes(provider);
const hasSkills = (provider: Provider): provider is SkillsProvider => (SKILLS_PROVIDERS as readonly Provider[]).includes(provider);

/** Whether an overview has the account lines: a CLI with an account reader (Claude Code, Codex), checked in Settings. Decided from the saved setup before any result. */
const hasAccount = (provider: Provider, setup: Setup): boolean => hasAccountReader(provider) && allows(setup, "account", provider);

/**
 * The areas whose read an agent's overview may start when it opens: the CLI and the feature both checked, and a reader for that CLI. OpenCode has none.
 * The account read is Claude Code's and Codex's only, and needs the CLI only.
 */
export function overviewReads(saved: SetupChoice | undefined, provider: Provider): AreaKey[] {
  const setup = setupOf(saved);
  return [
    ...(hasMcp(provider) && allows(setup, "mcp", provider) ? ["mcp" as const] : []),
    ...(hasSkills(provider) && allows(setup, "skills", provider) ? ["skills" as const] : []),
    ...(hasAccount(provider, setup) ? ["account" as const] : []),
  ];
}

function installedValue(row: InventoryRow): string {
  if (row.installed === "") return OVERVIEW_TEXTS.checking;
  if (row.installed === "not found") return OVERVIEW_TEXTS.notFound;
  return OVERVIEW_TEXTS.installed[row.method ?? "unknown"];
}

function sessionsValue(row: InventoryRow, timeZone: string | undefined): string {
  return OVERVIEW_TEXTS.sessions(row.sessions, row.lastUsed === undefined ? undefined : formatDate(row.lastUsed, timeZone));
}

function mcpValue(provider: McpProvider, setup: Setup, result: McpResult | undefined): string {
  if (!allows(setup, "mcp", provider)) return OVERVIEW_TEXTS.mcpOff;
  if (result === undefined) return OVERVIEW_TEXTS.reading;
  if (result.state === "not-checked") return OVERVIEW_TEXTS.mcpOff; // The config changed since: the read found the feature off.
  const file = result[provider];
  switch (file.state) {
    case "servers": return String(mergeServers(file.servers).length);
    case "no-file": return MCP_TEXTS.noFile;
    case "unreadable": return MCP_TEXTS.unreadable;
    case "off": return OVERVIEW_TEXTS.mcpOff;
  }
}

function skillsValue(provider: SkillsProvider, setup: Setup, result: SkillsResult | undefined): string {
  if (!allows(setup, "skills", provider)) return OVERVIEW_TEXTS.skillsOff;
  if (result === undefined) return OVERVIEW_TEXTS.reading;
  if (result.state === "not-checked") return OVERVIEW_TEXTS.skillsOff;
  const cli = result[provider];
  if (cli.state === "off") return OVERVIEW_TEXTS.skillsOff;
  const count = mergeSkills(cli.skills).length; // One per name, as the Skills page counts them.
  if (!cli.unreadable) return String(count);
  return count === 0 ? SKILLS_TEXTS.unreadable : OVERVIEW_TEXTS.skillsPartly(count);
}

type FixedField = keyof typeof OVERVIEW_TEXTS.labels;
const line = (field: FixedField, value: string): OverviewLine => ({ field, label: OVERVIEW_TEXTS.labels[field], value });

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** The label of a usage window: `Weekly` for a week, else whole days or whole hours, else its position (`Limit 1`, `Limit 2`). */
export function windowLabel(minutes: number | undefined, position: number): string {
  const words = OVERVIEW_TEXTS.windows;
  if (minutes === undefined) return words.position(position);
  if (minutes === MINUTES_PER_WEEK) return words.weekly;
  if (minutes % MINUTES_PER_DAY === 0) return words.days(minutes / MINUTES_PER_DAY);
  if (minutes % MINUTES_PER_HOUR === 0) return words.hours(minutes / MINUTES_PER_HOUR);
  return words.position(position);
}

/** The bar's colour level: amber from 80%, red from 95%. */
export function limitLevel(percent: number): LimitLevel {
  if (percent >= 95) return "critical";
  if (percent >= 80) return "high";
  return "low";
}

/** When a window resets, in the app's time zone: the time when it is the same day as `now`, else the day and month. Undefined when it cannot be shown. */
export function resetText(seconds: number | undefined, now: Date, timeZone: string | undefined): string | undefined {
  if (seconds === undefined) return undefined;
  const moment = new Date(seconds * 1000);
  if (Number.isNaN(moment.getTime()) || Number.isNaN(now.getTime())) return undefined;
  const date = formatDate(moment.toISOString(), timeZone);
  const today = formatDate(now.toISOString(), timeZone);
  if (date.trim() === "" || today.trim() === "") return undefined;
  const day = (text: string): string => text.slice(0, DATE_WIDTH - " HH:mm".length); // dd/MM/yy
  return day(date) === day(today) ? formatTime(moment.toISOString(), timeZone) : date.slice(0, "dd/MM".length);
}

/** The label of a usage window as shown: its length's label, and the model after it for a window of one model (`Weekly Opus`). */
function limitLabel(window: UsageWindow, position: number): string {
  const label = windowLabel(window.windowDurationMins, position);
  return window.model === undefined ? label : OVERVIEW_TEXTS.windows.model(label, window.model);
}

/** The line of the usage window at `position` (from 1). */
function limitLine(window: UsageWindow, position: number, now: Date, timeZone: string | undefined): OverviewLine {
  const percent = Math.min(100, Math.max(0, Math.round(window.usedPercent)));
  const reset = resetText(window.resetsAt, now, timeZone);
  return {
    field: `limit-${String(position)}`, label: limitLabel(window, position), value: OVERVIEW_TEXTS.usage(percent, reset),
    limit: { percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) },
  };
}

/** The plan as shown: its first letter capital (`plus` is `Plus`). The reader already refused control characters and cut it. */
const planValue = (plan: string): string => plan.charAt(0).toUpperCase() + plan.slice(1);

/**
 * The lines of an account that was read, whichever CLI it came from. A login with no plan limits shows its kind only; a login Jarbas cannot name
 * shows its email, or nothing; a subscription shows its email and organisation (or the service's name), its plan, and its usage windows in order.
 */
function accountLines(account: Account, now: Date, timeZone: string | undefined): OverviewLine[] {
  if (account.type === "kind") return [line("account", OVERVIEW_TEXTS.accountKinds[account.kind])];
  if (account.type === "other") return account.email === undefined ? [] : [line("account", account.email)];
  const identity = account.email === undefined && account.organization === undefined ? OVERVIEW_TEXTS.services[account.service] : OVERVIEW_TEXTS.identity(account.email, account.organization);
  return [
    line("account", identity),
    ...(account.plan === undefined ? [] : [line("plan", planValue(account.plan))]),
    ...(account.limits ?? []).map((window, index) => limitLine(window, index + 1, now, timeZone)),
  ];
}

/**
 * The account part of Claude Code's and Codex's overviews: nothing for another CLI or one that is not checked (decided from the saved setup, before
 * any result); `reading` while the read runs; the alert, and no line, when it failed; nothing when the read found the CLI not checked after all.
 */
function accountPart(provider: Provider, setup: Setup, result: AccountResult | undefined, now: Date, timeZone: string | undefined): { lines: OverviewLine[]; alert?: string } {
  if (!hasAccount(provider, setup)) return { lines: [] };
  if (result === undefined) return { lines: [line("account", OVERVIEW_TEXTS.reading)] };
  if (result.state === "not-checked") return { lines: [] };
  if (result.outcome === "failed") return { lines: [], alert: OVERVIEW_TEXTS.accountFailed };
  return { lines: accountLines(result.account, now, timeZone) };
}

/**
 * The overview of one agent. Installed and Sessions need no setup and are always there. Everything else is there only when the CLI is checked in
 * Settings, and a note says so when it is not: the version (none for a program that was not found), the MCP servers and the skills (none for a CLI
 * Jarbas has no reader for; `off` when the feature is not checked, decided from the saved setup before any result, so an earlier page's result is
 * never shown), the config file's fixed name, and for Claude Code and Codex the account, plan, and usage limits (or one alert line when they could not be read). Built
 * from fixed texts, numbers, the Home table's date, and the account's whitelisted texts: never a path.
 */
export function agentOverview({ row, saved, mcp, skills, account, timeZone, now = new Date() }: OverviewInput): AgentOverview {
  const { provider } = row;
  const setup = setupOf(saved);
  const title = cliName(provider);
  const installed = line("installed", installedValue(row));
  const sessions = line("sessions", sessionsValue(row, timeZone));
  if (!allows(setup, "version", provider)) return { title, lines: [installed, sessions], note: OVERVIEW_TEXTS.notChecked(title) };
  const config = provider === "opencode" ? undefined : OVERVIEW_TEXTS.config[provider];
  const part = accountPart(provider, setup, account, now, timeZone);
  return {
    title,
    ...(part.alert === undefined ? {} : { alert: part.alert }),
    lines: [
      installed,
      ...(row.version === "" ? [] : [line("version", printable(row.version))]),
      ...part.lines,
      sessions,
      ...(hasMcp(provider) ? [line("mcp", mcpValue(provider, setup, mcp))] : []),
      ...(hasSkills(provider) ? [line("skills", skillsValue(provider, setup, skills))] : []),
      ...(config === undefined ? [] : [line("config", config)]),
    ],
  };
}
