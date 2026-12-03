import type { Provider } from "../../catalog/catalog.js";
import type { StateLine } from "../../inventory/state-line.js";
import { cellWidth, fit, printable } from "../../text.js";
import { GAP, agentLabel } from "../lib/row.js";

/** A run of text of one style: the Agent label of a provider is coloured by the screen, a dim piece is drawn dim. */
export interface Piece {
  text: string;
  /** The provider whose colour (`agentColor`) the screen gives this text. */
  provider?: Provider;
  dim?: boolean;
}

export const plain = (text: string): Piece => ({ text });

/** The label of a provider as a piece the screen colours. */
export const agentPiece = (provider: Provider): Piece => ({ text: printable(agentLabel(provider)), provider });

/** The text of a line, without its styles. */
export const piecesText = (pieces: readonly Piece[]): string => pieces.map((piece) => piece.text).join("");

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

/** The name column keeps at least this many cells whenever the line is wide enough for them, so a name stays useful. */
const MIN_NAME_WIDTH = 16;

/**
 * Cells of the name column of a table line `width` cells wide: a fixed column in the middle (`fixed` cells), the last column in full
 * (`last` cells), and two gaps. The name column takes what the last column leaves, up to `max` (the longest name that is kept), and never
 * less than 16 cells while the line has them. So on a narrow line the last column is the one that is cut.
 */
export function nameColumnWidth(width: number, fixed: number, last: number, max: number): number {
  const room = width - fixed - 2 * GAP.length;
  return Math.max(0, Math.min(max, Math.max(room - last, Math.min(MIN_NAME_WIDTH, room))));
}

/** One table line: the name cell cut to `nameWidth`, the middle cells, and the last cells, with a gap between, cut to `width` and never ending in padding. */
export function tableLine(name: string, nameWidth: number, middle: Piece[], last: Piece[], width: number): Piece[] {
  return cutPieces(trimEnd([plain(fit(name, nameWidth)), plain(GAP), ...middle, plain(GAP), ...last]), width);
}

/** The pieces of a fixed state line: a CLI's label in its colour and the fixed text, or a note, cut to `width`. Every text is made printable. */
export function statePieces(line: StateLine, width: number): Piece[] {
  if (line.kind === "note") return cutPieces([plain(printable(line.text))], width);
  return cutPieces([agentPiece(line.provider), plain(`: ${printable(line.text)}`)], width);
}
