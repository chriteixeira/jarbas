import type { Provider } from "../catalog/catalog.js";
import { fit, printable } from "../tui/text.js";

/** The transports an entry may name. The value that is returned is always one of these constants, never the text of the file. */
const TYPES = ["stdio", "http", "sse", "ws", "sdk"] as const;
export type McpType = (typeof TYPES)[number] | "unknown";

/** The longest server name that is kept, in terminal cells. A longer one is cut and ends in an ellipsis. */
export const MCP_NAME_MAX = 40;

/** The providers whose config files are read. */
export type McpProvider = Extract<Provider, "claude-code" | "codex">;

/**
 * One MCP server as the MCP servers screen shows it: the three things the privacy rule allows to leave the parsers.
 * Nothing else of an entry is read into it, so no field can carry a command, an argument, a URL, or a value.
 */
export interface McpServer {
  provider: McpProvider;
  /** The map key, made printable and cut to `MCP_NAME_MAX`. */
  name: string;
  type: McpType;
  /** True only for a Codex entry whose `enabled` is literally `false`. */
  disabled: boolean;
}

/** A parsed value that is a table or an object: not null, not an array, not a date. (A TOML table has no prototype, so the prototype is not checked.) */
export function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

/** Only the existence of a key is checked. Its value is never read. */
function has(entry: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(entry, key);
}

/**
 * The transport. An entry with a `type` key is what that key says when it is one of the known ones, and `unknown` for any other
 * value (a type that Mirante does not know is not guessed from the other keys). Only an entry without a `type` key is judged by its keys:
 * `stdio` with a `command` key, `http` with a `url` key, else `unknown`. The result is a constant of this file, never the entry's own text.
 */
function typeOf(entry: Record<string, unknown>): McpType {
  if (has(entry, "type")) return TYPES.find((type) => type === entry["type"]) ?? "unknown";
  if (has(entry, "command")) return "stdio";
  return has(entry, "url") ? "http" : "unknown";
}

/**
 * The servers of one parsed `mcpServers` map or `mcp_servers` table. Every server is built from scratch from the key
 * and the three derived facts: the entry itself is never spread, copied, or returned. A value that is not a table, and an
 * entry that is not a table, give nothing. `honourEnabled` (Codex) reads `enabled` and only compares it with `false`.
 * The result is sorted by name.
 */
export function serversOf(provider: McpProvider, map: unknown, honourEnabled: boolean): McpServer[] {
  if (!isTable(map)) return [];
  const servers: McpServer[] = [];
  for (const [key, entry] of Object.entries(map)) {
    if (!isTable(entry)) continue;
    servers.push({ provider, name: fit(printable(key), MCP_NAME_MAX, false), type: typeOf(entry), disabled: honourEnabled && entry["enabled"] === false });
  }
  return servers.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
