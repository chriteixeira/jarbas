import { isTable, serversOf } from "./mcp-entries.js";
import type { McpServer } from "./mcp-entries.js";

/**
 * The user-level MCP servers of the text of a `.claude.json`, or undefined when the text is not a JSON object.
 * Only the top-level `mcpServers` is looked at: no other key of the document is read, not `projects`, `oauthAccount`,
 * the ID keys, or anything with prompt text. The parsed document lives only inside this call. A parse error is dropped, never
 * shown: its message can quote the text.
 */
export function claudeServers(text: string): McpServer[] | undefined {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isTable(document)) return undefined;
  return serversOf("claude-code", document["mcpServers"], false);
}
