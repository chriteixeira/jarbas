import type { Provider } from "../../../catalog/catalog.js";
import type { InstallMethod } from "../../../providers/install-method.js";

/**
 * The fixed words of an agent's overview. Each is at most 78 characters (`status-texts.test.ts`), the values with their label in front too. No path but
 * the two fixed config file names that the MCP servers texts already name.
 */
export const OVERVIEW_TEXTS = {
  /** The label of each line, in the order they are drawn. */
  labels: { installed: "Installed", version: "Version", sessions: "Sessions", mcp: "MCP servers", skills: "Skills", config: "Config" },
  /** The Installed value of a found program, by how it was installed. `unknown` says only that it is there. */
  installed: { homebrew: "yes, with Homebrew", npm: "yes, with npm", nvm: "yes, with nvm", native: "yes, native installer", unknown: "yes" } satisfies Record<InstallMethod, string>,
  notFound: "not found",
  /** Installed while detection has not answered. */
  checking: "checking",
  /** MCP servers or Skills while their read runs. */
  reading: "reading",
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
