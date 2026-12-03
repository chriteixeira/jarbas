import { parse } from "smol-toml";
import { isTable, serversOf } from "./mcp-entries.js";
import type { McpServer } from "./mcp-entries.js";

/**
 * The MCP servers of the text of a Codex `config.toml`, or undefined when the text is not valid TOML. Only the
 * `mcp_servers` table is looked at: no other table or key is read. The one module that imports `smol-toml`. The parsed
 * document lives only inside this call, and a parse error is dropped, never shown: its message quotes the text.
 */
export function codexServers(text: string): McpServer[] | undefined {
  let document: unknown;
  try {
    document = parse(text);
  } catch {
    return undefined;
  }
  if (!isTable(document)) return undefined;
  return serversOf("codex", document["mcp_servers"], true);
}
