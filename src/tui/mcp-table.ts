import type { Provider } from "../catalog/catalog.js";
import { MCP_NAME_MAX } from "../inventory/mcp-entries.js";
import type { McpLine } from "../inventory/mcp-view.js";
import { GAP, agentLabel } from "./row.js";
import { cellWidth, fit, printable } from "./text.js";

export const MCP_HEADER = { server: "Server", type: "Type", agents: "Agents" } as const;

/** The suffix after the label of a Codex server that is switched off. It is dim, and never coloured. */
export const DISABLED_SUFFIX = " (disabled)";
/** The widest type is `unknown`, so no type is cut. `mixed` is shorter. */
const TYPE_WIDTH = 7;
/** The Agents column in full: `Claude, Codex (disabled)`. */
const AGENTS_WIDTH = cellWidth("Claude, Codex") + cellWidth(DISABLED_SUFFIX);
/** The Server column keeps at least this many cells whenever the line is wide enough for them, so a name stays useful. */
const MIN_SERVER_WIDTH = 16;

/**
 * Cells of the Server column for a line `width` cells wide. The Type column is fixed; the Server column takes what the full Agents
 * column leaves, up to the longest name that is kept, and never less than 16 cells while the line has them. So at 80 columns
 * (76 inside the frame) the name has its 40 cells and the Agents cell is whole; on a narrower line the Agents cell, the last column, is the one that is cut.
 */
export function serverWidth(width: number): number {
  const room = width - TYPE_WIDTH - 2 * GAP.length;
  return Math.max(0, Math.min(MCP_NAME_MAX, Math.max(room - AGENTS_WIDTH, Math.min(MIN_SERVER_WIDTH, room))));
}

/** A run of text of one style: the Agent label of a provider is coloured by the screen, a dim piece is drawn dim. */
export interface Piece {
  text: string;
  /** The provider whose colour (`agentColor`) the screen gives this text. */
  provider?: Provider;
  dim?: boolean;
}

export const plain = (text: string): Piece => ({ text });

/** `pieces` cut to `width` cells, ending in an ellipsis when something was cut, like `fit`. The cut piece keeps its style. */
export function cutPieces(pieces: readonly Piece[], width: number): Piece[] {
  if (width <= 0) return [];
  if (pieces.reduce((total, piece) => total + cellWidth(piece.text), 0) <= width) return [...pieces];
  const kept: Piece[] = [];
  let used = 0;
  for (const piece of pieces) {
    let text = "";
    for (const char of piece.text) {
      const next = cellWidth(char);
      if (used + next > width - 1) {
        kept.push({ ...piece, text }, plain("…"));
        return kept.filter((item) => item.text !== "");
      }
      text += char;
      used += next;
    }
    kept.push(piece);
  }
  return kept;
}

/** The pieces without the spaces at the end of the last one: a line never ends in padding. */
export function trimEnd(pieces: Piece[]): Piece[] {
  const out = [...pieces];
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (last === undefined) break;
    const text = last.text.trimEnd();
    if (text === "") { out.pop(); continue; }
    out[out.length - 1] = { ...last, text };
    break;
  }
  return out;
}

/** The Agents cell of a server: the labels in provider order, each coloured, separated by `, `, a switched-off one followed by the dim suffix. */
function agentPieces(agents: Extract<McpLine, { kind: "server" }>["agents"]): Piece[] {
  return agents.flatMap((agent, index): Piece[] => [
    ...(index > 0 ? [plain(", ")] : []),
    { text: printable(agentLabel(agent.provider)), provider: agent.provider },
    ...(agent.disabled ? [{ text: DISABLED_SUFFIX, dim: true }] : []),
  ]);
}

function tableLine(server: string, type: string, agents: Piece[], width: number): Piece[] {
  const cells = [plain(fit(server, serverWidth(width))), plain(GAP), plain(fit(type, TYPE_WIDTH)), plain(GAP), ...agents];
  return cutPieces(trimEnd(cells), width);
}

/** The column header line, as text. */
export function mcpHeaderLine(width: number): string {
  return tableLine(MCP_HEADER.server, MCP_HEADER.type, [plain(MCP_HEADER.agents)], width).map((piece) => piece.text).join("");
}

/**
 * One line as pieces of text, never wider than `width`, so it never wraps. A server line is the name (cut to its column), the type, and the
 * Agents cell (cut last, with its colours kept); a state line is the agent label in its colour and the fixed text; a note is plain text. Every
 * text is made printable.
 */
export function mcpPieces(item: McpLine, width: number): Piece[] {
  switch (item.kind) {
    case "server": return tableLine(printable(item.name), item.type, agentPieces(item.agents), width);
    case "state": return cutPieces([{ text: printable(agentLabel(item.provider)), provider: item.provider }, plain(`: ${printable(item.text)}`)], width);
    case "note": return cutPieces([plain(printable(item.text))], width);
  }
}

/** The text of a line, without its styles. */
export const piecesText = (pieces: readonly Piece[]): string => pieces.map((piece) => piece.text).join("");
