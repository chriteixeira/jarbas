import path from "node:path";
import { displayTitle } from "../../catalog/catalog.js";
import type { CatalogEntry, Provider } from "../../catalog/catalog.js";
import { DATE_WIDTH, formatDate } from "./date.js";
import { cellWidth, fit, printable } from "../../text.js";

/** The words of one list row, before any padding or colour. Every text field is safe to print. */
interface RowParts {
  provider: Provider;
  date: string;
  agent: string;
  title: string;
  /** Folder name only, shown under the label `Folder`. The branch is in the Details box and the search. */
  project: string;
  archived: boolean;
}

/** One padded or cut cell per column. The title cell already holds the archived mark. */
export interface RowCells {
  date: string;
  agent: string;
  title: string;
  project: string;
}

/** The UI says "Agent". The word "provider" stays in code and stored data. */
const AGENT_LABELS: Record<Provider, string> = { "claude-code": "Claude", codex: "Codex", opencode: "OpenCode" };
/** The full display name of each CLI, for the Setup screen, the Skills popup, and an agent's overview (through `cliName`). The short label above is for the Agent column and field. */
export const CLI_DISPLAY_NAMES: Record<Provider, string> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode" };
/** The width of the Agent column: the longest label, so none is cut. */
export const AGENT_WIDTH = Math.max(...Object.values(AGENT_LABELS).map((label) => label.length));
export const ARCHIVED_MARK = " [archived]";
export const GAP = "  ";
/** Columns taken by the selection marker, the date, the agent, and the gaps after them and before the project. */
const FIXED_WIDTH = 2 + DATE_WIDTH + GAP.length + AGENT_WIDTH + GAP.length * 2;
/** The Folder column takes at most this share of the row's inner width, and never more than `MAX_FOLDER_WIDTH` cells. */
const FOLDER_SHARE = 0.4;
const MAX_FOLDER_WIDTH = 40;
/** The title keeps this many cells when the width allows. */
const MIN_TITLE_WIDTH = 20;
/** The Folder column keeps at least this many cells (the label `Folder` is 6) before the title may go below its minimum. */
const MIN_FOLDER_WIDTH = 8;

export const HEADER_PARTS: Omit<RowParts, "provider"> = { date: "Date", agent: "Agent", title: "Title", project: "Folder", archived: false };

export function agentLabel(provider: Provider): string {
  return AGENT_LABELS[provider];
}

/** The full name of a CLI (`Claude Code`, from `CLI_DISPLAY_NAMES`), where the short agent label (`Claude`) is not enough: Settings, and the title of an agent's overview. */
export function cliName(provider: Provider): string {
  return CLI_DISPLAY_NAMES[provider];
}

/**
 * The words of one row: last activity date (in `timeZone`), agent label, display
 * title, and project. Provider text passes through `printable`, so nothing in it can control the terminal.
 */
export function rowParts(entry: CatalogEntry, timeZone?: string): RowParts {
  return {
    provider: entry.provider,
    date: formatDate(entry.native?.updatedAt ?? entry.updatedAt, timeZone),
    agent: agentLabel(entry.provider),
    title: printable(displayTitle(entry)),
    project: printable(path.basename(entry.projectPath)),
    archived: entry.archived,
  };
}

/**
 * Widths of the two flexible columns for a line `width` cells wide. `longestProject` is the widest
 * folder text on screen: the column is never wider than that or than its label. It takes up to 40
 * percent of `width`, at most 40 cells, and leaves the title at least 20 cells when the width allows
 * (a line too narrow for that splits what is left in half, the title keeping the larger half). The title gets the rest.
 */
export function columnWidths(width: number, longestProject = Number.POSITIVE_INFINITY): { title: number; project: number } {
  const remaining = Math.max(0, width - FIXED_WIDTH);
  const titleFloor = remaining <= 2 * MIN_FOLDER_WIDTH ? Math.ceil(remaining / 2) : Math.min(MIN_TITLE_WIDTH, remaining - MIN_FOLDER_WIDTH);
  const wanted = Math.min(MAX_FOLDER_WIDTH, Math.floor(width * FOLDER_SHARE), Math.max(longestProject, cellWidth(HEADER_PARTS.project)));
  const project = Math.max(0, Math.min(wanted, remaining - titleFloor));
  return { title: remaining - project, project };
}

/** The widest folder text of these rows, in cells. */
export function longestProject(rows: Pick<RowParts, "project">[]): number {
  return rows.reduce((longest, row) => Math.max(longest, cellWidth(row.project)), 0);
}

/** The title cut to its column. The archived mark is kept whole when the column is wide enough for it. */
function titleCell(parts: Omit<RowParts, "provider">, width: number): string {
  if (!parts.archived) return fit(parts.title, width);
  if (width < cellWidth(ARCHIVED_MARK) + 4) return fit(`${parts.title}${ARCHIVED_MARK}`, width);
  return fit(parts.title, width - cellWidth(ARCHIVED_MARK)) + ARCHIVED_MARK;
}

/**
 * Cuts and pads every column to a line `width` cells wide, after the 2-cell marker. The last cell is
 * cut, never padded. `longest` is the widest folder text on screen (see `columnWidths`).
 */
export function rowCells(parts: Omit<RowParts, "provider">, width: number, longest?: number): RowCells {
  const widths = columnWidths(width, longest);
  return {
    date: fit(parts.date, DATE_WIDTH),
    agent: fit(parts.agent, AGENT_WIDTH),
    title: titleCell(parts, widths.title),
    project: fit(parts.project, widths.project, false),
  };
}

/** Claude's brand orange. */
export const CLAUDE_ORANGE = "#D97757";
/** Codex's colour: the ChatGPT green. */
export const CODEX_GREEN = "#10A37F";
/** OpenCode's colour: a mid grey that reads on dark and light themes (the ANSI `gray` and `dimColor` can vanish on some themes). */
export const OPENCODE_GREY = "#8A8A8A";

/** The colour of each agent's label. A `Record`, so adding a provider without a colour does not compile. */
const AGENT_COLORS: Record<Provider, string> = { "claude-code": CLAUDE_ORANGE, codex: CODEX_GREEN, opencode: OPENCODE_GREY };

/**
 * The one source of agent colours: the colour of an agent's label wherever the TUI draws it (the Agent cell of the list, the Agent
 * column of the CLI table on Home, the Agent value of the Details box). Colour is never the only signal: the label text always stays.
 * The selected list row is drawn without it (see `rowStyle`).
 */
export function agentColor(provider: Provider): string {
  return AGENT_COLORS[provider];
}

/** The cyan of the screen: the keys in the hint line. Cyan reads on light and dark themes. */
export const CYAN = "cyan";

/**
 * What the colours mean, in the Setup screen and Home's CLI table. Every one is also a word or a mark on screen, so nothing needs colour to read:
 * `(not found)` is yellow, `experimental` magenta, and red is only for a failure and for a usage limit from 95% (Claude Code's and Codex's overviews). A checked box is in the Jarbas green (`ACCENT_COLOR`).
 */
export const NOT_FOUND_COLOR = "yellow";
export const EXPERIMENTAL_COLOR = "magenta";
export const FAILURE_COLOR = "red";
/** A span written between backticks in a fixed text (a program or a command) is drawn in this colour, without the backticks. A terminal cannot change the font. */
export const CODE_COLOR = "cyan";

/** How a column header is drawn, in a framed panel and in its unframed fallback: dim, so the rows come first. */
export const PANEL_HEADER_STYLE = { dimColor: true } as const;

interface RowStyle {
  inverse: boolean;
  /** Whether the project is dimmed. Not on the selected row, where dim text would be hard to read. */
  dimProject: boolean;
}

/**
 * How a row is drawn, the same for every agent: the selected row is inverted, the others are plain
 * with a dim project. The selected row has no agent colour, because a coloured name under inverse
 * would turn into coloured text on the terminal's own background colour, or coloured blocks, and that
 * is not reliably readable.
 */
export function rowStyle(selected: boolean): RowStyle {
  return selected ? { inverse: true, dimProject: false } : { inverse: false, dimProject: true };
}
