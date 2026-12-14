import { NOT_FOUND } from "../../../inventory/rows.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import { EXPERIMENTAL_LABEL, statusLabel } from "../../../providers/status.js";
import { AGENT_WIDTH, GAP, agentLabel } from "../../lib/row.js";
import { LIMIT_LINE_TEXTS, cut } from "../../lib/limits.js";
import type { HomeLimit, HomeLimitWindow, LimitSegment } from "../../lib/limits.js";
import { cellWidth, fit, printable } from "../../../text.js";

const HEADER = { agent: "Agent", version: "Version", sessions: "Sessions", week: "Week" } as const;

/** The limit columns, in this order: the window each shows (its short name in `HomeLimit`) and its header. */
const LIMIT_COLUMNS = [
  { window: LIMIT_LINE_TEXTS.windows.fiveHours, header: LIMIT_LINE_TEXTS.windows.fiveHours },
  { window: LIMIT_LINE_TEXTS.windows.week, header: HEADER.week },
] as const;
type LimitColumn = (typeof LIMIT_COLUMNS)[number];

const SESSIONS_WIDTH = cellWidth(HEADER.sessions);
/**
 * The Version column takes what is left of the line, up to this many cells. With no limit columns, on Home's framed panel (the two columns of the row
 * mark taken off), it has the whole 20 from 59 columns.
 */
const MAX_VERSION_WIDTH = 20;
/** The widest fixed text of the Version column is `not checked` (11 cells): the limit columns give way before Version is cut below it. */
const MIN_VERSION_WIDTH = 11;
/**
 * The Agent column of this table: the label, then the status word of an experimental provider next to it (`OpenCode experimental`), so
 * the other columns line up. The list's own Agent column keeps `AGENT_WIDTH`.
 */
const AGENT_CELL_WIDTH = AGENT_WIDTH + 1 + cellWidth(EXPERIMENTAL_LABEL);
/** Every column but Version and the limit columns, with the gaps between them. */
const FIXED_WIDTH = AGENT_CELL_WIDTH + SESSIONS_WIDTH + 2 * GAP.length;
/** A limit cell with its share alone: as wide as the widest share, `100%`. */
const SHARE_WIDTH = cellWidth(LIMIT_LINE_TEXTS.share(100));
/** A limit cell with its reset too: a reset is a time (`HH:mm`) or a date (`dd/MM`), five cells either way, so `100% (23:59)`. */
const RESET_WIDTH = SHARE_WIDTH + cellWidth(LIMIT_LINE_TEXTS.shortReset("23:59"));
/** The failed refresh mark after the last limit cell, one space before it. */
const MARK_WIDTH = 1 + cellWidth(LIMIT_LINE_TEXTS.failed);

/**
 * How the table is drawn at one width, the same for the header and every row: the limit columns shown, whether their cells carry the reset times,
 * whether the rows keep room for the failed refresh mark, and the cells of the Version column.
 */
export interface TableShape {
  width: number;
  columns: readonly LimitColumn[];
  resets: boolean;
  mark: boolean;
  version: number;
}

/** Cells of the Version column for a line `width` cells wide with no limit column. */
export function versionWidth(width: number): number {
  return Math.max(0, Math.min(MAX_VERSION_WIDTH, width - FIXED_WIDTH));
}

/** The cells the limit columns take, with the gap before each and the mark after them. */
function limitsWidth(columns: number, resets: boolean, mark: boolean): number {
  return columns * (GAP.length + (resets ? RESET_WIDTH : SHARE_WIDTH)) + (mark ? MARK_WIDTH : 0);
}

const windowOf = (limit: HomeLimit | undefined, column: LimitColumn): HomeLimitWindow | undefined => limit?.windows.find((window) => window.label === column.window);

/**
 * The shape of a table `width` cells wide over these limits. A limit column is shown when some CLI has its window, and the mark's room is kept when
 * some CLI's refresh failed. The reset times come first when some window has one and every row fits them with Version at least `MIN_VERSION_WIDTH`
 * cells; else the shares alone, under the same rule; else no limit column, and Version takes what is left as without limits (`versionWidth`).
 */
export function tableShape(width: number, limits: readonly HomeLimit[]): TableShape {
  const columns = LIMIT_COLUMNS.filter((column) => limits.some((limit) => windowOf(limit, column) !== undefined));
  const mark = columns.length > 0 && limits.some((limit) => limit.failed !== undefined);
  const hasReset = limits.some((limit) => columns.some((column) => windowOf(limit, column)?.reset !== undefined));
  const tries = columns.length === 0 ? [] : hasReset ? [true, false] : [false];
  for (const resets of tries) {
    const room = width - FIXED_WIDTH - limitsWidth(columns.length, resets, mark);
    if (room >= MIN_VERSION_WIDTH) return { width, columns, resets, mark, version: Math.min(MAX_VERSION_WIDTH, room) };
  }
  return { width, columns: [], resets: false, mark: false, version: versionWidth(width) };
}

/** What one line holds before it is cut: the Agent cell, the Version and Sessions cells, the pieces of each limit cell shown, and the mark when there is one. */
interface Cells {
  agent: string;
  version: string;
  sessions: string;
  limits: readonly (readonly LimitSegment[])[];
  failed: boolean;
}

/** One limit cell padded to its width: its pieces (cut, in case) and the spaces after them. */
function limitCell(pieces: readonly LimitSegment[], width: number): LimitSegment[] {
  const shown = cut(pieces, width);
  const used = shown.reduce((total, piece) => total + cellWidth(piece.text), 0);
  return [...shown, { text: " ".repeat(Math.max(0, width - used)) }];
}

/** The pieces of one line, every column cut or padded to its width: the agent label, the status word, the plain middle, then the limit cells and the mark. */
function linePieces(cells: Cells, shape: TableShape): LimitSegment[] {
  const agent = fit(cells.agent, AGENT_CELL_WIDTH);
  const middle = [GAP, fit(cells.version, shape.version), GAP, fit(cells.sessions.padStart(SESSIONS_WIDTH), SESSIONS_WIDTH)].join("");
  const cellWidthOf = shape.resets ? RESET_WIDTH : SHARE_WIDTH;
  const limits = shape.columns.flatMap((_, index) => [{ text: GAP }, ...limitCell(cells.limits[index] ?? [], cellWidthOf)]);
  const mark: LimitSegment[] = !shape.mark ? [] : cells.failed ? [{ text: " " }, { text: LIMIT_LINE_TEXTS.failed, failed: true }] : [{ text: " ".repeat(MARK_WIDTH) }];
  return [{ text: agent.slice(0, AGENT_WIDTH) }, { text: agent.slice(AGENT_WIDTH) }, { text: middle }, ...limits, ...mark];
}

/**
 * The text of the pieces, trailing spaces removed and cut to the width as one line (never longer, so it never wraps), split back into the pieces it
 * came from. A cut line is a prefix of the text with an ellipsis: the ellipsis goes with the piece that was cut.
 */
function cutPieces(pieces: readonly LimitSegment[], width: number): LimitSegment[] {
  const text = fit(pieces.map((piece) => piece.text).join("").trimEnd(), width, false);
  const shown: LimitSegment[] = [];
  let at = 0;
  for (const piece of pieces) {
    if (at >= text.length) break;
    shown.push({ ...piece, text: text.slice(at, at + piece.text.length) });
    at += piece.text.length;
  }
  return shown;
}

/** The column header line. */
export function headerLine(shape: TableShape): string {
  const cells: Cells = { agent: HEADER.agent, version: HEADER.version, sessions: HEADER.sessions, limits: shape.columns.map((column) => [{ text: column.header }]), failed: false };
  return cutPieces(linePieces(cells, shape), shape.width).map((piece) => piece.text).join("");
}

/** The Agent cell: the label padded to its column, then the status word, if the provider has one. */
function agentCell(provider: InventoryRow["provider"]): string {
  const status = statusLabel(provider);
  return `${printable(agentLabel(provider)).padEnd(AGENT_WIDTH)}${status === "" ? "" : ` ${status}`}`;
}

/** The Version cell: the Installed column's `not found` for a program detection did not find, else the version text (`checking` while detection runs). */
function versionCell(row: InventoryRow): string {
  return row.installed === NOT_FOUND ? NOT_FOUND : printable(row.version);
}

/** A limit cell's pieces: the share in its level's colour, then the reset when the shape has room for it and it is known. Empty with no such window. */
function windowPieces(window: HomeLimitWindow | undefined, resets: boolean): LimitSegment[] {
  if (window === undefined) return [];
  const share: LimitSegment = { text: LIMIT_LINE_TEXTS.share(window.percent), level: window.level };
  return resets && window.reset !== undefined ? [share, { text: LIMIT_LINE_TEXTS.shortReset(window.reset) }] : [share];
}

/**
 * One provider's line in three parts: the agent label and the status word next to it, as they appear in the line (cut with the line, padded to their
 * columns), and the rest as pieces: plain text, each share in its level's colour, and the failed refresh mark in red. The screen colours the first in
 * the agent colour and the second in the status colour and draws the pieces through `LimitSegments`, so the colour wraps the text that was already cut.
 * `limit` is the CLI's limits, if it has any to show: without them its limit cells are empty.
 */
export function rowSegments(row: InventoryRow, limit: HomeLimit | undefined, shape: TableShape): { agent: string; status: string; rest: LimitSegment[] } {
  const cells: Cells = {
    agent: agentCell(row.provider), version: versionCell(row), sessions: String(row.sessions),
    limits: shape.columns.map((column) => windowPieces(windowOf(limit, column), shape.resets)), failed: limit?.failed !== undefined,
  };
  const [agent, status, ...rest] = cutPieces(linePieces(cells, shape), shape.width);
  return { agent: agent?.text ?? "", status: status?.text ?? "", rest };
}
