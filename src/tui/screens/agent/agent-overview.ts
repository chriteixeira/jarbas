import type { Provider } from "../../../catalog/catalog.js";
import { allows, choiceSetup } from "../../../config/setup.js";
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
import type { Account, AccountProvider, UsageWindow } from "../../../providers/account.js";
import { formatDate, formatTime } from "../../lib/date.js";
import { WEEK_MINS, limitLevel, resetText } from "../../lib/limits.js";
import type { LimitLevel } from "../../lib/limits.js";
import { cliName } from "../../lib/row.js";
import { printable } from "../../../text.js";
import { OVERVIEW_TEXTS } from "./agent-texts.js";

/** The field of a usage window: `limit-1` for the first one shown, and so on. Each is its own field, so each line has its own key. */
export type LimitField = `limit-${string}`;

/**
 * The fields of an overview. `account`, `plan`, and the usage windows (`limit-1`, `limit-2`, ...) are Claude Code's and Codex's, from the app's account
 * store, which keeps them in memory until Jarbas quits: read with Show usage limits, or when the overview opens with nothing read yet while that CLI is
 * checked in Settings (the `account` action of `allows`), and again on `r` there. `limits` is the one line of the Usage limits panel when it has no
 * window to show (yet).
 */
export type OverviewField = "installed" | "version" | "sessions" | "mcp" | "skills" | "config" | "account" | "plan" | LimitField | "limits";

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
 * `dim` marks a value that is not there (yet), `-` or `reading`. A line with no label (`limits`) is drawn from the left, with no label column.
 */
export interface OverviewLine {
  field: OverviewField;
  label: string;
  value: string;
  limit?: LimitParts;
  dim?: boolean;
}

/** The panels of an overview: the CLI's own (titled with its full name), and Claude Code's and Codex's account and usage limits. */
export type SectionKey = "cli" | "account" | "limits";

/** One panel of the overview: its title and its lines. Every section has at least one line. */
export interface OverviewSection {
  key: SectionKey;
  title: string;
  lines: OverviewLine[];
}

/** The status line above the hints: what runs (`busy`, with a spinner), or the failed account read (in red). */
export interface OverviewStatus {
  text: string;
  busy: boolean;
}

/**
 * What the overview page draws: its title (the CLI's full name), its sections in order (the CLI's first, always there), the one note of a CLI that
 * is not checked in Settings, the status line, when there is something to say, and whether `r` reads the account again (the hints list it).
 */
export interface AgentOverview {
  title: string;
  sections: OverviewSection[];
  note?: string;
  status?: OverviewStatus;
  /** True when the page has the Account panels and no account read runs: `r` then reads this CLI's account again. Absent reads as false. */
  refresh?: boolean;
}

/** What the overview is built from: the agent's row of the Home table, the saved setup, and the results of the reads its page started. */
export interface OverviewInput {
  row: InventoryRow;
  saved: SetupChoice | undefined;
  mcp: McpResult | undefined;
  skills: SkillsResult | undefined;
  /** This CLI's account as the app's store holds it (Claude Code and Codex only), or undefined when nothing was read yet. */
  account?: AccountResult;
  /** True while the store reads this CLI's account. An account that was read stays shown meanwhile; anything else shows as `reading`. */
  accountReading?: boolean;
  /** True while the store reads any account (another CLI's too): `r` is then ignored, so it is not offered. Absent: as `accountReading`. */
  accountsBusy?: boolean;
  /** When the account shown was read (ISO), from the store. */
  accountReadAt?: string;
  /** When a refresh of this CLI's account failed over the account shown (ISO), from the store: the page keeps the numbers and says so in red. */
  accountFailedAt?: string;
  /** Time zone of the last-used date and the reset times. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** The moment the page is drawn, to show a reset time today as a time and another as a date. Defaults to now; tests pass one. */
  now?: Date;
}


const hasMcp = (provider: Provider): provider is McpProvider => (MCP_PROVIDERS as readonly Provider[]).includes(provider);
const hasSkills = (provider: Provider): provider is SkillsProvider => (SKILLS_PROVIDERS as readonly Provider[]).includes(provider);

/** Whether an overview has the Account and Usage limits panels: a CLI with an account reader (Claude Code, Codex), checked in Settings. Decided from the saved setup before any result. */
const hasAccount = (provider: Provider, setup: Setup): boolean => hasAccountReader(provider) && allows(setup, "account", provider);

/** Whether `provider`'s overview shows the account and may read it (on opening with nothing read yet, and on `r`): Claude Code or Codex, checked in Settings. */
export function overviewHasAccount(saved: SetupChoice | undefined, provider: Provider): provider is AccountProvider {
  return hasAccount(provider, choiceSetup(saved));
}

/**
 * The areas whose read an agent's overview starts when it opens: the CLI and the feature both checked, and a reader for that CLI. OpenCode has none.
 * The account is not one of them: the app reads it into its store (`overviewHasAccount`).
 */
export function overviewReads(saved: SetupChoice | undefined, provider: Provider): AreaKey[] {
  const setup = choiceSetup(saved);
  return [
    ...(hasMcp(provider) && allows(setup, "mcp", provider) ? ["mcp" as const] : []),
    ...(hasSkills(provider) && allows(setup, "skills", provider) ? ["skills" as const] : []),
  ];
}

/** The Home row's texts of a check that has not answered: Installed is empty until detection answers, and Version says `checking` (`inventoryRows`). */
const DETECTING = "";
const VERSION_CHECKING = "checking";

/** A value that is undefined has not been read yet: the line shows a dim `-`. */
type Value = string | undefined;

function installedValue(row: InventoryRow): Value {
  if (row.installed === DETECTING) return undefined;
  if (row.installed === "not found") return OVERVIEW_TEXTS.notFound;
  return OVERVIEW_TEXTS.installed[row.method ?? "unknown"];
}

function sessionsValue(row: InventoryRow, timeZone: string | undefined): string {
  return OVERVIEW_TEXTS.sessions(row.sessions, row.lastUsed === undefined ? undefined : formatDate(row.lastUsed, timeZone));
}

function versionValue(row: InventoryRow): Value {
  return row.version === VERSION_CHECKING ? undefined : printable(row.version);
}

function mcpValue(provider: McpProvider, setup: Setup, result: McpResult | undefined): Value {
  if (!allows(setup, "mcp", provider)) return OVERVIEW_TEXTS.mcpOff;
  if (result === undefined) return undefined;
  if (result.state === "not-checked") return OVERVIEW_TEXTS.mcpOff; // The config changed since: the read found the feature off.
  const file = result[provider];
  switch (file.state) {
    case "servers": return String(mergeServers(file.servers).length);
    case "no-file": return MCP_TEXTS.noFile;
    case "unreadable": return MCP_TEXTS.unreadable;
    case "off": return OVERVIEW_TEXTS.mcpOff;
  }
}

function skillsValue(provider: SkillsProvider, setup: Setup, result: SkillsResult | undefined): Value {
  if (!allows(setup, "skills", provider)) return OVERVIEW_TEXTS.skillsOff;
  if (result === undefined) return undefined;
  if (result.state === "not-checked") return OVERVIEW_TEXTS.skillsOff;
  const cli = result[provider];
  if (cli.state === "off") return OVERVIEW_TEXTS.skillsOff;
  const count = mergeSkills(cli.skills).length; // One per name, as the Skills page counts them.
  if (!cli.unreadable) return String(count);
  return count === 0 ? SKILLS_TEXTS.unreadable : OVERVIEW_TEXTS.skillsPartly(count);
}

type FixedField = keyof typeof OVERVIEW_TEXTS.labels;
/** A line with a label of its own, or a dim `-` when its value is not there (yet). */
const line = (field: FixedField, value: Value): OverviewLine =>
  ({ field, label: OVERVIEW_TEXTS.labels[field], ...(value === undefined ? { value: OVERVIEW_TEXTS.empty, dim: true } : { value }) });
/** The one dim line of the Usage limits panel when it has no window to show: `reading` before the answer, `-` after it. */
const limitsPlaceholder = (value: string): OverviewLine => ({ field: "limits", label: "", value, dim: true });

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

/** The label of a usage window: `Weekly` for a week, else whole days or whole hours, else its position (`Limit 1`, `Limit 2`). */
export function windowLabel(minutes: number | undefined, position: number): string {
  const words = OVERVIEW_TEXTS.windows;
  if (minutes === undefined) return words.position(position);
  if (minutes === WEEK_MINS) return words.weekly;
  if (minutes % MINUTES_PER_DAY === 0) return words.days(minutes / MINUTES_PER_DAY);
  if (minutes % MINUTES_PER_HOUR === 0) return words.hours(minutes / MINUTES_PER_HOUR);
  return words.position(position);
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


/** The Account panel's two lines, always both: a value not read (yet), or not given, is `-`. */
const accountSection = (account: Value, plan: Value): OverviewSection =>
  ({ key: "account", title: OVERVIEW_TEXTS.sections.account, lines: [line("account", account), line("plan", plan)] });
/** The Usage limits panel: a line per window, or one dim line in their place. */
const limitsSection = (lines: OverviewLine[]): OverviewSection => ({ key: "limits", title: OVERVIEW_TEXTS.sections.limits, lines });

/**
 * The panels of an account that was read, whichever CLI it came from. A login with no plan limits (an API key, a cloud provider) shows its kind and
 * no Usage limits panel; a login Jarbas cannot name shows its email, or `-`, and no Usage limits panel either; a subscription shows its email and
 * organisation (or the service's name), its plan, and its usage windows in order, or one `-` line when it gave none.
 */
function readSections(account: Account, now: Date, timeZone: string | undefined): OverviewSection[] {
  if (account.type === "kind") return [accountSection(OVERVIEW_TEXTS.accountKinds[account.kind], undefined)];
  if (account.type === "other") return [accountSection(account.email, undefined)];
  const identity = account.email === undefined && account.organization === undefined ? OVERVIEW_TEXTS.services[account.service] : OVERVIEW_TEXTS.identity(account.email, account.organization);
  const windows = (account.limits ?? []).map((window, index) => limitLine(window, index + 1, now, timeZone));
  return [
    accountSection(identity, account.plan === undefined ? undefined : planValue(account.plan)),
    limitsSection(windows.length === 0 ? [limitsPlaceholder(OVERVIEW_TEXTS.empty)] : windows),
  ];
}

/**
 * The account panels of Claude Code's and Codex's overviews: none for another CLI or one that is not checked (decided from the saved setup, before
 * any result); the empty fields and `reading` while the read runs, and the empty fields when it failed; none when the read found the CLI not checked
 * after all (the config changed since).
 */
function accountSections(provider: Provider, setup: Setup, result: AccountResult | undefined, now: Date, timeZone: string | undefined): OverviewSection[] {
  if (!hasAccount(provider, setup)) return [];
  if (result === undefined) return [accountSection(undefined, undefined), limitsSection([limitsPlaceholder(OVERVIEW_TEXTS.reading)])];
  if (result.state === "not-checked") return [];
  if (result.outcome === "failed") return [accountSection(undefined, undefined), limitsSection([limitsPlaceholder(OVERVIEW_TEXTS.empty)])];
  return readSections(result.account, now, timeZone);
}

/** What the status line says, from what is still pending, in this order: detection, the MCP servers and skills, the account. */
interface Pending {
  detection: boolean;
  reads: boolean;
  account: boolean;
  failed: boolean;
  /** The text of a refresh that failed over the account shown, when there is one and no read of this CLI runs. */
  refreshFailed?: string;
}

/**
 * The status line: the failed account read, in red, while the store holds that failure (until the next read of this CLI, even while another read
 * of the page runs), or a refresh that failed over the account shown, in red, while no read of this CLI runs; else the first pending part with a
 * spinner, else nothing.
 */
function statusOf(pending: Pending, name: string): OverviewStatus | undefined {
  const words = OVERVIEW_TEXTS.status;
  if (pending.failed) return { text: OVERVIEW_TEXTS.accountFailed, busy: false };
  if (pending.refreshFailed !== undefined) return { text: pending.refreshFailed, busy: false };
  if (pending.detection) return { text: words.checking, busy: true };
  if (pending.reads) return { text: words.reading, busy: true };
  if (pending.account) return { text: words.account(name), busy: true };
  return undefined;
}

/** The CLI's own panel of a checked CLI: Installed, the version (none for a program that was not found), Sessions, MCP servers, Skills, and Config. */
function cliLines(row: InventoryRow, setup: Setup, mcp: McpResult | undefined, skills: SkillsResult | undefined, timeZone: string | undefined): OverviewLine[] {
  const { provider } = row;
  const config = provider === "opencode" ? undefined : OVERVIEW_TEXTS.config[provider];
  return [
    line("installed", installedValue(row)),
    ...(row.version === "" ? [] : [line("version", versionValue(row))]),
    line("sessions", sessionsValue(row, timeZone)),
    ...(hasMcp(provider) ? [line("mcp", mcpValue(provider, setup, mcp))] : []),
    ...(hasSkills(provider) ? [line("skills", skillsValue(provider, setup, skills))] : []),
    ...(config === undefined ? [] : [line("config", config)]),
  ];
}

/**
 * The overview of one agent. Installed and Sessions need no setup and are always there. Everything else is there only when the CLI is checked in
 * Settings, and a note says so when it is not: the version (none for a program that was not found), the MCP servers and the skills (none for a CLI
 * Jarbas has no reader for; `off` when the feature is not checked, decided from the saved setup before any result, so an earlier page's result is
 * never shown), the config file's fixed name, and for Claude Code and Codex the Account and Usage limits panels. A value not read yet is a dim `-`,
 * and the status line says what runs. Built from fixed texts, numbers, the Home table's date, and the account's whitelisted texts: never a path.
 */
export function agentOverview({ row, saved, mcp, skills, account, accountReading = false, accountsBusy = accountReading, accountReadAt, accountFailedAt, timeZone, now = new Date() }: OverviewInput): AgentOverview {
  const { provider } = row;
  const setup = choiceSetup(saved);
  const title = cliName(provider);
  const detecting = row.installed === DETECTING;
  if (!allows(setup, "version", provider)) {
    const lines = [line("installed", installedValue(row)), line("sessions", sessionsValue(row, timeZone))];
    const status = statusOf({ detection: detecting, reads: false, account: false, failed: false }, title);
    return { title, sections: [{ key: "cli", title, lines }], note: OVERVIEW_TEXTS.notChecked(title), refresh: false, ...(status === undefined ? {} : { status }) };
  }
  const lines = cliLines(row, setup, mcp, skills, timeZone);
  const shown = shownAccount(account, accountReading);
  const accountPart = accountSections(provider, setup, shown, now, timeZone);
  const status = statusOf({
    detection: detecting || row.version === VERSION_CHECKING,
    reads: (hasMcp(provider) && allows(setup, "mcp", provider) && mcp === undefined) || (hasSkills(provider) && allows(setup, "skills", provider) && skills === undefined),
    account: accountPart.length > 0 && (shown === undefined || accountReading),
    failed: shown?.state === "read" && shown.outcome === "failed" && accountPart.length > 0,
    ...(accountPart.length > 0 && !accountReading ? refreshFailedText(shown, accountReadAt, accountFailedAt, timeZone) : {}),
  }, title);
  return { title, sections: [{ key: "cli", title, lines }, ...accountPart], refresh: accountPart.length > 0 && !accountsBusy, ...(status === undefined ? {} : { status }) };
}

/** The red line of a refresh that failed over an account that was read, with both times; nothing when there is no such failure or a time cannot be shown. */
function refreshFailedText(shown: AccountResult | undefined, readAt: string | undefined, failedAt: string | undefined, timeZone: string | undefined): { refreshFailed?: string } {
  if (shown?.state !== "read" || shown.outcome !== "read" || readAt === undefined || failedAt === undefined) return {};
  const [failed, read] = [formatTime(failedAt, timeZone), formatTime(readAt, timeZone)];
  return failed === "" || read === "" ? {} : { refreshFailed: OVERVIEW_TEXTS.refreshFailed(failed, read) };
}

/** The account as the page shows it: while it is read again, an account that was read stays, and anything else (a failure, nothing yet) is `reading`. */
function shownAccount(account: AccountResult | undefined, reading: boolean): AccountResult | undefined {
  if (!reading || (account?.state === "read" && account.outcome === "read")) return account;
  return undefined;
}
