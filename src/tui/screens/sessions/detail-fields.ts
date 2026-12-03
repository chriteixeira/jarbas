import path from "node:path";
import { displayTitle } from "../../../catalog/catalog.js";
import type { CatalogEntry } from "../../../catalog/catalog.js";
import { DATE_WIDTH, formatDate } from "../../lib/date.js";
import type { Provider } from "../../../catalog/catalog.js";
import { agentColor, agentLabel } from "../../lib/row.js";
import { formatSize } from "./size.js";
import { cellWidth, fit, fitStart, printable } from "../../../text.js";

/** The values the Details box shows for one session, printable and not yet cut. Unknown values are "-". */
export interface DetailFields {
  title: string;
  /** The full project path, with the home directory shortened to `~`. */
  folder: string;
  /** Claude Code sessions only: the branch, `detached` or `-`. Undefined for the other providers, which show no Branch field. */
  branch?: string;
  created: string;
  updated: string;
  size: string;
  agent: string;
  /** The session's provider: the Agent value is drawn in its colour. */
  provider: Provider;
}

/** One piece of a details line: a dim label or a normal value, which may carry a colour (the agent's). */
export interface DetailPiece {
  text: string;
  label: boolean;
  /** The text colour of a value. Only the Agent value has one. */
  tint?: string;
}

const UNKNOWN = "-";
/** Width of the labels in the first column ("Created" and two spaces), the second ("Updated" and one) and the third ("Branch" and two). */
const LABEL_WIDTH = 9;
const SECOND_LABEL_WIDTH = 8;
const THIRD_LABEL_WIDTH = 8;
/** Width of a second-column value next to a Branch field: the longest agent label and the gap. */
const SECOND_VALUE_WIDTH = 15;
/** Git reports `HEAD` as the branch name when no branch is checked out. */
const DETACHED_HEAD = "HEAD";
const DETACHED_LABEL = "detached";
/** A long branch is cut to this many cells before the Branch field is dropped instead. */
const MIN_BRANCH_WIDTH = 4;
/** Width of a first-column value next to a second column: a date and three spaces. */
const FIRST_VALUE_WIDTH = DATE_WIDTH + 3;

/**
 * `projectPath` with `home` shortened to `~`. Only the home folder itself or a path inside it is
 * shortened, never a sibling that merely starts with the same letters. An empty, relative, or root
 * home changes nothing.
 */
export function homeRelative(projectPath: string, home: string): string {
  const base = home.replace(/[/\\]+$/, "");
  if (base === "" || !path.isAbsolute(home)) return projectPath;
  if (projectPath === base) return "~";
  if (projectPath.startsWith(`${base}${path.sep}`)) return `~${projectPath.slice(base.length)}`;
  return projectPath;
}

/** The folder, cut to `width` cells from its start so its last folder names stay. */
export function folderText(folder: string, width: number): string {
  return width <= 0 ? "" : fitStart(folder, width);
}

/** What the Branch field shows for a Claude Code session: the branch, `detached` for `HEAD`, or a dash when none is stored. */
function branchText(stored: string | undefined): string {
  if (!stored) return UNKNOWN;
  return stored === DETACHED_HEAD ? DETACHED_LABEL : printable(stored);
}

/** A formatted date, or "-" when it is unknown or unparseable. */
function dateOrUnknown(iso: string | undefined, timeZone: string | undefined): string {
  if (iso === undefined) return UNKNOWN;
  return formatDate(iso, timeZone).trim() || UNKNOWN;
}

/** What the Details box shows for `entry`. Provider text passes through `printable`. */
export function detailFields(entry: CatalogEntry, home: string, timeZone?: string): DetailFields {
  const { native } = entry;
  return {
    title: printable(displayTitle(entry)),
    folder: printable(homeRelative(entry.projectPath, home)),
    branch: entry.provider === "claude-code" ? branchText(native?.gitBranch) : undefined,
    created: dateOrUnknown(native?.createdAt, timeZone),
    updated: dateOrUnknown(native?.updatedAt ?? entry.updatedAt, timeZone),
    size: native?.sizeBytes !== undefined ? formatSize(native.sizeBytes) : UNKNOWN,
    agent: agentLabel(entry.provider),
    provider: entry.provider,
  };
}

const label = (text: string, width: number): DetailPiece => ({ text: text.padEnd(width), label: true });
const value = (text: string, tint?: string): DetailPiece => ({ text, label: false, ...(tint !== undefined ? { tint } : {}) });

/**
 * The four lines of the Details box for a box `width` cells wide inside: Title, Folder, then
 * Created with Updated, then Size with Agent and, for a Claude Code session, Branch. Every line fits
 * in `width`: the title is cut at its end, the folder at its start, the branch at its end. When
 * Branch does not fit beside Agent (with at least a few cells of value), it is left out first. When
 * the second fields (Updated, Agent) do not fit beside the first ones, the last two lines show
 * Created and Size alone; the list already shows the last activity and the agent.
 */
export function detailLines(fields: DetailFields, width: number): DetailPiece[][] {
  const room = Math.max(0, width - LABEL_WIDTH);
  const paired = LABEL_WIDTH + FIRST_VALUE_WIDTH + SECOND_LABEL_WIDTH + Math.max(cellWidth(fields.updated), cellWidth(fields.agent)) <= width;
  const first = (text: string): DetailPiece => value(paired ? text.padEnd(FIRST_VALUE_WIDTH) : fit(text, room, false));
  const branchRoom = width - (LABEL_WIDTH + FIRST_VALUE_WIDTH + SECOND_LABEL_WIDTH + SECOND_VALUE_WIDTH + THIRD_LABEL_WIDTH);
  const branch = fields.branch;
  const withBranch = paired && branch !== undefined && branchRoom >= Math.min(cellWidth(branch), MIN_BRANCH_WIDTH);
  const second = (text: string, tint?: string): DetailPiece => value(withBranch ? text.padEnd(SECOND_VALUE_WIDTH) : text, tint);
  return [
    [label("Title", LABEL_WIDTH), value(fit(fields.title, room, false))],
    [label("Folder", LABEL_WIDTH), value(folderText(fields.folder, room))],
    [label("Created", LABEL_WIDTH), first(fields.created), ...(paired ? [label("Updated", SECOND_LABEL_WIDTH), value(fields.updated)] : [])],
    [
      label("Size", LABEL_WIDTH), first(fields.size),
      ...(paired ? [label("Agent", SECOND_LABEL_WIDTH), second(fields.agent, agentColor(fields.provider))] : []),
      ...(withBranch ? [label("Branch", THIRD_LABEL_WIDTH), value(fit(branch, branchRoom, false))] : []),
    ],
  ];
}
