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
import { formatDate } from "../../lib/date.js";
import { cliName } from "../../lib/row.js";
import { printable } from "../../../text.js";
import { OVERVIEW_TEXTS } from "./agent-texts.js";

/**
 * The fields of an overview, in the order they are drawn. Slices 2 and 3 add `account`, `plan`, and `limits` (the usage limits) here, read only behind
 * a new Settings option that `allows` gates; until then nothing reads them and no line stands in for them.
 */
export type OverviewField = "installed" | "version" | "sessions" | "mcp" | "skills" | "config";

/** One line of the overview: a label and its value, both fixed texts or numbers. Never a path but the fixed config file names. */
export interface OverviewLine {
  field: OverviewField;
  label: string;
  value: string;
}

/** What the overview page draws: its title (the CLI's full name), its lines, and the one note of a CLI that is not checked in Settings. */
export interface AgentOverview {
  title: string;
  lines: OverviewLine[];
  note?: string;
}

/** What the overview is built from: the agent's row of the Home table, the saved setup, and the results of the reads its page started. */
export interface OverviewInput {
  row: InventoryRow;
  saved: SetupChoice | undefined;
  mcp: McpResult | undefined;
  skills: SkillsResult | undefined;
  /** Time zone of the last-used date. Defaults to the system zone; tests pass one. */
  timeZone?: string;
}

/** The saved choice as the one rule (`allows`) reads it. No saved choice allows nothing. */
function setupOf(saved: SetupChoice | undefined): Setup {
  return saved === undefined ? defaultSetup() : { saved: true, clis: saved.clis, features: saved.features };
}

const hasMcp = (provider: Provider): provider is McpProvider => (MCP_PROVIDERS as readonly Provider[]).includes(provider);
const hasSkills = (provider: Provider): provider is SkillsProvider => (SKILLS_PROVIDERS as readonly Provider[]).includes(provider);

/** The areas whose read an agent's overview may start when it opens: the CLI and the feature both checked, and a reader for that CLI. OpenCode has none. */
export function overviewReads(saved: SetupChoice | undefined, provider: Provider): AreaKey[] {
  const setup = setupOf(saved);
  return [
    ...(hasMcp(provider) && allows(setup, "mcp", provider) ? ["mcp" as const] : []),
    ...(hasSkills(provider) && allows(setup, "skills", provider) ? ["skills" as const] : []),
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

const line = (field: OverviewField, value: string): OverviewLine => ({ field, label: OVERVIEW_TEXTS.labels[field], value });

/**
 * The overview of one agent. Installed and Sessions need no setup and are always there. Everything else is there only when the CLI is checked in
 * Settings, and a note says so when it is not: the version (none for a program that was not found), the MCP servers and the skills (none for a CLI
 * Jarbas has no reader for; `off` when the feature is not checked, decided from the saved setup before any result, so an earlier page's result is
 * never shown), and the config file's fixed name. Built from fixed texts, numbers, and the Home table's date: never a path.
 */
export function agentOverview({ row, saved, mcp, skills, timeZone }: OverviewInput): AgentOverview {
  const { provider } = row;
  const setup = setupOf(saved);
  const title = cliName(provider);
  const installed = line("installed", installedValue(row));
  const sessions = line("sessions", sessionsValue(row, timeZone));
  if (!allows(setup, "version", provider)) return { title, lines: [installed, sessions], note: OVERVIEW_TEXTS.notChecked(title) };
  const config = provider === "opencode" ? undefined : OVERVIEW_TEXTS.config[provider];
  return {
    title,
    lines: [
      installed,
      ...(row.version === "" ? [] : [line("version", printable(row.version))]),
      sessions,
      ...(hasMcp(provider) ? [line("mcp", mcpValue(provider, setup, mcp))] : []),
      ...(hasSkills(provider) ? [line("skills", skillsValue(provider, setup, skills))] : []),
      ...(config === undefined ? [] : [line("config", config)]),
    ],
  };
}
