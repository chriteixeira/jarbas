import type { InventoryRow } from "../../../inventory/rows.js";
import { EXPERIMENTAL_LABEL, statusLabel } from "../../../providers/status.js";
import { AGENT_WIDTH, GAP, agentLabel } from "../../lib/row.js";
import { DATE_WIDTH, formatDate } from "../../lib/date.js";
import { cellWidth, fit, printable } from "../../../text.js";

const HEADER = { agent: "Agent", installed: "Installed", version: "Version", sessions: "Sessions", lastUsed: "Last used" } as const;

/** The widest fixed text of the Installed column is `not found` (9 cells), also the width of its label. */
const INSTALLED_WIDTH = 9;
const SESSIONS_WIDTH = cellWidth(HEADER.sessions);
/**
 * The Version column takes what is left of the line, up to this many cells. On Home's framed panel, with the two columns of the row mark, it has
 * 14 cells at 80 columns (a release such as `2.1.150` is whole; a pre-release such as `0.168.0-alpha.12` is cut) and 16 from 82 columns.
 */
const MAX_VERSION_WIDTH = 20;
/**
 * The Agent column of this table: the label, then the status word of an experimental provider next to it (`OpenCode experimental`), so
 * the other columns line up. The list's own Agent column keeps `AGENT_WIDTH`.
 */
const AGENT_CELL_WIDTH = AGENT_WIDTH + 1 + cellWidth(EXPERIMENTAL_LABEL);
const FIXED_WIDTH = AGENT_CELL_WIDTH + INSTALLED_WIDTH + SESSIONS_WIDTH + DATE_WIDTH + 4 * GAP.length;

/** Cells of the Version column for a line `width` cells wide. */
export function versionWidth(width: number): number {
  return Math.max(0, Math.min(MAX_VERSION_WIDTH, width - FIXED_WIDTH));
}

interface Cells {
  agent: string;
  installed: string;
  version: string;
  sessions: string;
  lastUsed: string;
}

/** One line of the table, every column cut or padded to its width, the whole line cut to `width` and trailing spaces removed. Never longer than `width`, so it never wraps. */
function line(cells: Cells, width: number): string {
  const text = [
    fit(cells.agent, AGENT_CELL_WIDTH),
    fit(cells.installed, INSTALLED_WIDTH),
    fit(cells.version, versionWidth(width)),
    fit(cells.sessions.padStart(SESSIONS_WIDTH), SESSIONS_WIDTH),
    fit(cells.lastUsed, DATE_WIDTH, false),
  ].join(GAP);
  return fit(text.trimEnd(), width, false);
}

/** The column header line. */
export function headerLine(width: number): string {
  return line({ agent: HEADER.agent, installed: HEADER.installed, version: HEADER.version, sessions: HEADER.sessions, lastUsed: HEADER.lastUsed }, width);
}

/**
 * One provider's line in three pieces: the agent label and the status word next to it, as they appear in the line (cut with the line,
 * padded to their columns), and the rest. The screen colours the first in the agent colour and the second in the status colour and draws the
 * third plain, so the colour wraps the text that was already cut.
 */
export function rowSegments(row: InventoryRow, width: number, timeZone?: string): { agent: string; status: string; rest: string } {
  const text = rowText(row, width, timeZone);
  return { agent: text.slice(0, AGENT_WIDTH), status: text.slice(AGENT_WIDTH, AGENT_CELL_WIDTH), rest: text.slice(AGENT_CELL_WIDTH) };
}

/** The Agent cell: the label padded to its column, then the status word, if the provider has one. */
function agentCell(provider: InventoryRow["provider"]): string {
  const status = statusLabel(provider);
  return `${printable(agentLabel(provider)).padEnd(AGENT_WIDTH)}${status === "" ? "" : ` ${status}`}`;
}

function rowText(row: InventoryRow, width: number, timeZone?: string): string {
  return line({
    agent: agentCell(row.provider), installed: row.installed, version: printable(row.version),
    sessions: String(row.sessions), lastUsed: row.lastUsed === undefined ? "" : formatDate(row.lastUsed, timeZone),
  }, width);
}
