import { MCP_NAME_MAX } from "../../../../inventory/mcp/mcp-entries.js";
import type { McpRow } from "../../../../inventory/mcp/mcp-view.js";
import { agentPiece, nameColumnWidth, piecesText, plain, tableLine } from "../../../components/pieces.js";
import type { Piece } from "../../../components/pieces.js";
import { cellWidth, fit, printable } from "../../../../text.js";

const MCP_HEADER = { server: "Server", type: "Type", agents: "Agents" } as const;

/** The suffix after the label of a Codex server that is switched off. It is dim, and never coloured. */
const DISABLED_SUFFIX = " (disabled)";
/** The widest type is `unknown`, so no type is cut. `mixed` is shorter. */
const TYPE_WIDTH = 7;
/** The Agents column in full: `Claude, Codex (disabled)`. */
const AGENTS_WIDTH = cellWidth("Claude, Codex") + cellWidth(DISABLED_SUFFIX);

/**
 * Cells of the Server column for a line `width` cells wide (`nameColumnWidth`: the Type column is fixed, the full Agents column is kept
 * if it can be). So on the unframed page at 80 columns (76 after the indent and the selection mark) the name has its 40 cells and the Agents cell is whole; in the
 * panel (74 after the borders, their padding, and the mark) the name has 39. On a narrower line the Agents cell, the last column, is the one that is cut.
 */
export const serverWidth = (width: number): number => nameColumnWidth(width, TYPE_WIDTH, AGENTS_WIDTH, MCP_NAME_MAX);

/** The Agents cell of a server: the labels in provider order, each coloured, separated by `, `, a switched-off one followed by the dim suffix. */
function agentPieces(agents: McpRow["agents"]): Piece[] {
  return agents.flatMap((agent, index): Piece[] => [
    ...(index > 0 ? [plain(", ")] : []),
    agentPiece(agent.provider),
    ...(agent.disabled ? [{ text: DISABLED_SUFFIX, dim: true }] : []),
  ]);
}

const serverLine = (server: string, type: string, agents: Piece[], width: number): Piece[] =>
  tableLine(server, serverWidth(width), [plain(fit(type, TYPE_WIDTH))], agents, width);

/** The column header line, as text. */
export function mcpHeaderLine(width: number): string {
  return piecesText(serverLine(MCP_HEADER.server, MCP_HEADER.type, [plain(MCP_HEADER.agents)], width));
}

/** The pieces of a server row, never wider than `width`, so it never wraps: the name (cut to its column), the type, and the Agents cell (cut last, with its colours kept). The name is made printable. */
export function mcpPieces(row: McpRow, width: number): Piece[] {
  return serverLine(printable(row.name), row.type, agentPieces(row.agents), width);
}
