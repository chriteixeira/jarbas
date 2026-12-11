import type { Provider } from "../../../catalog/catalog.js";
import type { InstallMethod } from "../../../providers/install-method.js";
import type { AccountKind, AccountService, LimitModel } from "../../../providers/account.js";

/** The model names of a usage window of one model. */
const OVERVIEW_MODELS = { opus: "Opus", sonnet: "Sonnet" } as const satisfies Record<LimitModel, string>;

/**
 * The fixed words of an agent's overview. Each is at most 78 characters (`status-texts.test.ts`), the values with their label in front too. No path but
 * the two fixed config file names that the MCP servers texts already name.
 */
export const OVERVIEW_TEXTS = {
  /** The label of each line with a label of its own: the CLI panel's, then the Account panel's. */
  labels: { installed: "Installed", version: "Version", account: "Account", plan: "Plan", sessions: "Sessions", mcp: "MCP servers", skills: "Skills", config: "Config" },
  /** The Installed value of a found program, by how it was installed. `unknown` says only that it is there. */
  installed: { homebrew: "yes, with Homebrew", npm: "yes, with npm", nvm: "yes, with nvm", native: "yes, native installer", unknown: "yes" } satisfies Record<InstallMethod, string>,
  notFound: "not found",
  /** The value of a field that has not been read yet, or that the read did not give. Drawn dim. */
  empty: "-",
  /** The one dim line of the Usage limits panel while the account read runs: which windows there are is not known before the answer. */
  reading: "reading",
  /** The titles of the panels under the CLI's own panel (Claude Code's and Codex's overviews). */
  sections: { account: "Account", limits: "Usage limits" },
  /** The status line above the hints while something runs, the first of these that is pending. A spinner is drawn before it. */
  status: {
    checking: "Checking the installation...",
    reading: "Reading MCP servers and skills...",
    account: (name: string): string => `Reading the ${name} account and limits...`,
  },
  /** The status line of Claude Code's or Codex's overview when its last account read failed, whatever the reason, in red, until the next read of it. Never the provider's text. */
  accountFailed: "The account and usage limits could not be read.",
  /** The status line, in red, when a refresh failed and the page still shows the numbers read before: when it failed, and when they were read. Never the provider's text. */
  refreshFailed: (failed: string, read: string): string => `Refresh failed at ${failed}. Showing the numbers read at ${read}.`,
  /** The Account value of a login that has no plan limits. */
  accountKinds: { apiKey: "API key", amazonBedrock: "Amazon Bedrock", googleCloud: "Google Cloud", googleVertex: "Google Vertex AI" } satisfies Record<AccountKind, string>,
  /** The Account value of a subscription that gave no email and no organisation that may be shown. */
  services: { chatgpt: "ChatGPT", claude: "Claude account" } satisfies Record<AccountService, string>,
  /** The Account value of a subscription: the email, and the organisation (Codex: the workspace) in parentheses when there is one. */
  identity: (email: string | undefined, workspace: string | undefined): string => [email, workspace === undefined ? undefined : `(${workspace})`].filter((part) => part !== undefined).join(" "),
  /**
   * The label of a usage limit, from the window's length: a week by name (300 minutes is `5-hour`), others by hours or days, and by position when
   * there is no length. A window of one model has the model's name after it (`Weekly Opus`).
   */
  windows: {
    weekly: "Weekly",
    hours: (hours: number): string => `${String(hours)}-hour`,
    days: (days: number): string => `${String(days)}-day`,
    position: (position: number): string => `Limit ${String(position)}`,
    models: OVERVIEW_MODELS,
    model: (label: string, model: LimitModel): string => `${label} ${OVERVIEW_MODELS[model]}`,
  },
  /** The text of a usage limit: the share used and, when the CLI gave it, when it resets (a time today, else a date). */
  usage: (percent: number, reset: string | undefined): string => (reset === undefined ? `${String(percent)}% used` : `${String(percent)}% used, resets ${reset}`),
  mcpOff: "off (turn on Read MCP servers in Settings)",
  skillsOff: "off (turn on Read skills in Settings)",
  /** Skills found while a folder that exists could not be listed. */
  skillsPartly: (count: number): string => `${String(count)}, a folder is unreadable`,
  /** The Sessions value: the count and, when there is one, the date it was last used (the Home table's format). */
  sessions: (count: number, lastUsed: string | undefined): string => (count === 0 || lastUsed === undefined ? String(count) : `${String(count)}, last used ${lastUsed}`),
  /** The one line of a CLI that is not checked in Settings, under the lines that need no setup. */
  notChecked: (name: string): string => `${name} is not checked in Settings.`,
  /** The fixed name of the config file, for the CLIs whose file Jarbas knows. OpenCode has none here. */
  config: { "claude-code": "~/.claude.json", codex: "~/.codex/config.toml" } satisfies Partial<Record<Provider, string>>,
} as const;
