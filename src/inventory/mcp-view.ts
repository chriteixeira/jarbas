import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import type { McpServer, McpType } from "./mcp-entries.js";
import type { McpFileResult, McpResult } from "./mcp-read.js";

/** The fixed lines of the MCP block that are not servers. Each is at most 78 characters (the per-CLI ones with the agent label in front). */
export const MCP_TEXTS = {
  notChecked: "MCP servers: not checked. Check a CLI and Read MCP servers in Settings.",
  checking: "checking",
  none: "No MCP servers found.",
  noFile: "no config file",
  unreadable: "unreadable",
  off: "CLI not checked in Settings",
} as const;

/** The type cell of a server that the CLIs do not agree on. */
const MIXED_TYPE = "mixed";

/** One CLI that has a server, and whether that CLI has it switched off (only Codex says so). */
interface McpAgent {
  provider: Provider;
  disabled: boolean;
}

/**
 * One line of the MCP block. A `server` line is one server merged across the CLIs that have it, a `state` line is the fixed
 * state of one CLI's file (`no config file`, `unreadable`, `CLI not checked in Settings`), and a `note` line is fixed text with no agent.
 */
export type McpLine =
  | { kind: "server"; name: string; type: McpType | typeof MIXED_TYPE; agents: McpAgent[] }
  | { kind: "state"; provider: Provider; text: string }
  | { kind: "note"; text: string };

/** The lines of the block, and whether they include servers (so the column header is worth a line). */
export interface McpView {
  table: boolean;
  lines: McpLine[];
}

const note = (text: string): McpView => ({ table: false, lines: [{ kind: "note", text }] });

/**
 * The servers of every CLI, one line per name. Servers are the same server when their cleaned, cut names are equal (nothing else of
 * a server is looked at, and nothing else exists on the rows to look at). The agents of a line follow the fixed provider order, the type
 * is the one every CLI agrees on or `mixed`, and the lines are sorted by name in code unit order. Built from scratch from the name, the type, the
 * provider, and the disabled flag of each server.
 */
export function mergeServers(servers: readonly McpServer[]): Extract<McpLine, { kind: "server" }>[] {
  const byName = new Map<string, Extract<McpLine, { kind: "server" }>>();
  for (const server of servers) {
    const known = byName.get(server.name);
    if (known === undefined) {
      byName.set(server.name, { kind: "server", name: server.name, type: server.type, agents: [{ provider: server.provider, disabled: server.disabled }] });
      continue;
    }
    if (known.type !== server.type) known.type = MIXED_TYPE;
    known.agents.push({ provider: server.provider, disabled: server.disabled });
  }
  const lines = [...byName.values()];
  // The agents of a line follow the provider order (`providerSchema.options`), the same as the CLI table on Home.
  for (const line of lines) line.agents.sort((a, b) => providerSchema.options.indexOf(a.provider) - providerSchema.options.indexOf(b.provider));
  return lines.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function stateLine(provider: Provider, file: McpFileResult): McpLine[] {
  switch (file.state) {
    case "servers": return [];
    case "no-file": return [{ kind: "state", provider, text: MCP_TEXTS.noFile }];
    case "unreadable": return [{ kind: "state", provider, text: MCP_TEXTS.unreadable }];
    case "off": return [{ kind: "state", provider, text: MCP_TEXTS.off }];
  }
}

/**
 * The MCP block from what the probe reported: one line per server (merged across the CLIs), then one fixed line for each CLI whose
 * file is missing or unusable, Claude Code first. When there is no line at all (both files readable, no servers) the block says so in one
 * line; when one file is unusable and the other has no servers, only the unusable one's line is shown. Not set yet is `checking`.
 */
export function mcpView(result: McpResult | undefined): McpView {
  if (result === undefined) return note(MCP_TEXTS.checking);
  if (result.state === "not-checked") return note(MCP_TEXTS.notChecked);
  const files: [Provider, McpFileResult][] = [["claude-code", result.claude], ["codex", result.codex]];
  const servers = mergeServers(files.flatMap(([, file]) => (file.state === "servers" ? file.servers : [])));
  const states = files.flatMap(([provider, file]) => stateLine(provider, file));
  const lines = [...servers, ...states];
  return lines.length === 0 ? note(MCP_TEXTS.none) : { table: servers.length > 0, lines };
}
