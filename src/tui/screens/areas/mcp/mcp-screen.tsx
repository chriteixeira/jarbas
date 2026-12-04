import type { McpRow } from "../../../../inventory/mcp/mcp-view.js";
import { AreaScreen } from "../area-screen.js";
import type { AreaScreenProps, AreaSpec } from "../area-screen.js";
import { mcpHeaderLine, mcpPieces } from "./mcp-table.js";
import { mcpTexts } from "./mcp-texts.js";
import { printable } from "../../../../text.js";

export type McpScreenProps = AreaScreenProps<McpRow>;

const MCP_AREA: AreaSpec<McpRow> = {
  title: "MCP servers",
  noun: "server",
  header: mcpHeaderLine,
  pieces: mcpPieces,
  item: (row) => ({ label: printable(row.name), texts: mcpTexts(row) }),
};

/**
 * The MCP servers area: the user-level servers of Claude Code and Codex, name and type only, in the shared inventory screen (`AreaScreen`). The
 * description bar says what the selected server's type means, and `?` opens the longer text.
 */
export function McpScreen(props: McpScreenProps) {
  return <AreaScreen area={MCP_AREA} {...props} />;
}
