import { MCP_NAME_MAX } from "../inventory/mcp-entries.js";
import type { McpLine } from "../inventory/mcp-view.js";
import { agentPiece, nameColumnWidth, piecesText, plain, statePieces, tableLine } from "./pieces.js";
import type { Piece } from "./pieces.js";
import { cellWidth, fit, printable } from "../text.js";

const MCP_HEADER = { server: "Server", type: "Type", agents: "Agents" } as const;

/** The suffix after the label of a Codex server that is switched off. It is dim, and never coloured. */
const DISABLED_SUFFIX = " (disabled)";
/** The widest type is `unknown`, so no type is cut. `mixed` is shorter. */
const TYPE_WIDTH = 7;
/** The Agents column in full: `Claude, Codex (disabled)`. */
const AGENTS_WIDTH = cellWidth("Claude, Codex") + cellWidth(DISABLED_SUFFIX);

/**
 * Cells of the Server column for a line `width` cells wide (`nameColumnWidth`: the Type column is fixed, the full Agents column is kept
 * if it can be). So at 80 columns (76 inside the frame) the name has its 40 cells and the Agents cell is whole; on a narrower line the
 * Agents cell, the last column, is the one that is cut.
 */
export const serverWidth = (width: number): number => nameColumnWidth(width, TYPE_WIDTH, AGENTS_WIDTH, MCP_NAME_MAX);

/** The Agents cell of a server: the labels in provider order, each coloured, separated by `, `, a switched-off one followed by the dim suffix. */
function agentPieces(agents: Extract<McpLine, { kind: "server" }>["agents"]): Piece[] {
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

/**
 * One line as pieces of text, never wider than `width`, so it never wraps. A server line is the name (cut to its column), the type, and the
 * Agents cell (cut last, with its colours kept); a state line and a note are `statePieces`. Every text is made printable.
 */
export function mcpPieces(item: McpLine, width: number): Piece[] {
  return item.kind === "server" ? serverLine(printable(item.name), item.type, agentPieces(item.agents), width) : statePieces(item, width);
}
