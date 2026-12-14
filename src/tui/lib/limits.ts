import type { AccountResult } from "../../inventory/account/account-read.js";
import type { AccountProvider, UsageWindow } from "../../providers/account.js";
import { cellWidth, fit } from "../../text.js";
import { ACCENT_COLOR, LIMIT_HIGH_COLOR } from "../components/accent.js";
import { DATE_WIDTH, formatDate, formatTime } from "./date.js";
import { FAILURE_COLOR, cliName } from "./row.js";

/** How full a usage limit is, for its colour: below 80%, from 80%, and from 95%. The percent is always written next to it. */
export type LimitLevel = "low" | "high" | "critical";

/** The colour of a usage limit by its level: the Jarbas green below 80%, the amber from 80%, red from 95%. The percent is always written next to it. */
export const LIMIT_COLORS: Record<LimitLevel, string> = { low: ACCENT_COLOR, high: LIMIT_HIGH_COLOR, critical: FAILURE_COLOR };

/** The length of the five-hour window, in minutes (Claude Code's and Codex's shorter window). */
export const FIVE_HOURS_MINS = 5 * 60;
/** The length of the weekly window, in minutes. */
export const WEEK_MINS = 7 * 24 * 60;

/** The level of a usage limit: amber from 80%, red from 95%. */
export function limitLevel(percent: number): LimitLevel {
  if (percent >= 95) return "critical";
  if (percent >= 80) return "high";
  return "low";
}

/** When a window resets, in the app's time zone: the time when it is the same day as `now`, else the day and month. Undefined when it cannot be shown. */
export function resetText(seconds: number | undefined, now: Date, timeZone: string | undefined): string | undefined {
  if (seconds === undefined) return undefined;
  const moment = new Date(seconds * 1000);
  if (Number.isNaN(moment.getTime()) || Number.isNaN(now.getTime())) return undefined;
  const date = formatDate(moment.toISOString(), timeZone);
  const today = formatDate(now.toISOString(), timeZone);
  if (date.trim() === "" || today.trim() === "") return undefined;
  const day = (text: string): string => text.slice(0, DATE_WIDTH - " HH:mm".length); // dd/MM/yy
  return day(date) === day(today) ? formatTime(moment.toISOString(), timeZone) : date.slice(0, "dd/MM".length);
}

/**
 * The fixed words of the usage limit lines on Home and of the warning in Sessions. A line is built from these, the CLI's name, numbers, and times
 * only: never an email, an organisation, or provider text.
 */
export const LIMIT_LINE_TEXTS = {
  /** The short names of the two windows Home and Sessions show. */
  windows: { fiveHours: "5h", week: "week" },
  /** The share used of a window, after its short name and a space. */
  share: (percent: number): string => `${String(percent)}%`,
  /** When a window resets, after its share (the overview's wording): a time today, else a date. */
  reset: (when: string): string => ` (resets ${when})`,
  /** When the numbers shown were read. */
  read: (time: string): string => `read ${time}`,
  /** In red, when a refresh failed and the line still shows the numbers read before. Never the provider's text. */
  refreshFailed: (time: string): string => `refresh failed ${time}`,
  /** Between the parts of a line. */
  separator: " · ",
  /** Between the CLI's name (padded to the widest name) and its windows. */
  gap: "  ",
} as const;

/** One window as Home and Sessions show it: its short name, the share used, its level (for the colour), and when it resets, when known. */
export interface HomeLimitWindow {
  label: string;
  percent: number;
  level: LimitLevel;
  reset?: string;
}

/** One CLI's limits: its windows, when they were read (`HH:mm`), and when a refresh failed over them (`HH:mm`), if one did. */
export interface HomeLimit {
  provider: AccountProvider;
  windows: HomeLimitWindow[];
  read?: string;
  failed?: string;
}

/** The usage windows of a stored result, when it is an account that was read and has some. Only the windows leave: nothing else of the account. */
export function storedWindows(result: AccountResult | undefined): UsageWindow[] {
  if (result?.state !== "read" || result.outcome !== "read" || result.account.type !== "subscription") return [];
  return result.account.limits ?? [];
}

/** The short name of a window Home shows: the five-hour one and the weekly one that counts every model. Any other window is the overview's alone. */
function shortLabel(window: UsageWindow): string | undefined {
  if (window.model !== undefined) return undefined;
  if (window.windowDurationMins === FIVE_HOURS_MINS) return LIMIT_LINE_TEXTS.windows.fiveHours;
  if (window.windowDurationMins === WEEK_MINS) return LIMIT_LINE_TEXTS.windows.week;
  return undefined;
}

/** What Home needs to draw one CLI's limits: the stored result and its times (ISO) from the app's account store. */
export interface LimitSource {
  provider: AccountProvider;
  result: AccountResult | undefined;
  readAt?: string;
  failedAt?: string;
}

/** A time of day as shown, or nothing for a time that cannot be shown. */
function timeOf(iso: string | undefined, timeZone: string | undefined): { time?: string } {
  const time = iso === undefined ? "" : formatTime(iso, timeZone);
  return time === "" ? {} : { time };
}

/**
 * One CLI's limits as Home and Sessions show them, or undefined when there is nothing to show: no account read (yet, or the read failed with nothing
 * read before), or no five-hour or weekly window. The windows come in the order the CLI gave them.
 */
export function homeLimit({ provider, result, readAt, failedAt }: LimitSource, now: Date, timeZone: string | undefined): HomeLimit | undefined {
  const windows = storedWindows(result).flatMap((window): HomeLimitWindow[] => {
    const label = shortLabel(window);
    if (label === undefined) return [];
    const percent = Math.min(100, Math.max(0, Math.round(window.usedPercent)));
    const reset = resetText(window.resetsAt, now, timeZone);
    return [{ label, percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) }];
  });
  if (windows.length === 0) return undefined;
  const read = timeOf(readAt, timeZone).time;
  const failed = timeOf(failedAt, timeZone).time;
  return { provider, windows, ...(read === undefined ? {} : { read }), ...(failed === undefined ? {} : { failed }) };
}

/** A piece of a drawn line: plain, a share used in its level's colour, dim, or red (the failed refresh). */
export interface LimitSegment {
  text: string;
  level?: LimitLevel;
  dim?: boolean;
  failed?: boolean;
}

/** The colour of a piece of a limit line: a share in its level's colour, a failed refresh in red, else none. */
export const segmentColor = (segment: LimitSegment): string | undefined => (segment.failed ? FAILURE_COLOR : segment.level === undefined ? undefined : LIMIT_COLORS[segment.level]);

/** One window's pieces: its short name, its share in its level's colour, and when it resets (only with `resets`, and when known). */
export function windowSegments(window: HomeLimitWindow, resets: boolean): LimitSegment[] {
  return [{ text: `${window.label} ` }, { text: LIMIT_LINE_TEXTS.share(window.percent), level: window.level }, ...(resets && window.reset !== undefined ? [{ text: LIMIT_LINE_TEXTS.reset(window.reset) }] : [])];
}

/** The cells the pieces take. */
export const widthOf = (segments: readonly LimitSegment[]): number => segments.reduce((total, segment) => total + cellWidth(segment.text), 0);

/** Cuts the segments to `width` cells, the last one shown ending in an ellipsis when it was cut. */
export function cut(segments: readonly LimitSegment[], width: number): LimitSegment[] {
  let left = width;
  const shown: LimitSegment[] = [];
  for (const segment of segments) {
    if (left <= 0) break;
    const text = fit(segment.text, left, false);
    shown.push({ ...segment, text });
    left -= cellWidth(text);
  }
  return shown;
}

/** The warning's pieces with or without the reset times: one per window at 80% or more, the CLI's name first, joined by the separator. */
function warningWith(limits: readonly HomeLimit[], resets: boolean): LimitSegment[] {
  const pieces = limits.flatMap((limit) => limit.windows.filter((window) => window.level !== "low").map((window) => [{ text: `${cliName(limit.provider)} ` }, ...windowSegments(window, resets)]));
  return pieces.flatMap((piece, index) => [...(index > 0 ? [{ text: LIMIT_LINE_TEXTS.separator }] : []), ...piece]).map((segment) => (segment.level === undefined ? { ...segment, dim: true } : segment));
}

/**
 * The usage warning of the Sessions status line, at most `width` cells: one piece per window at 80% or more (`Claude Code 5h 85% (resets 16:30)`),
 * joined by the separator, each share in its level's colour and the rest dim. Never the read time or a failed refresh (Home and the overview say
 * those). Empty when no window is at 80% or more. When it is too wide the reset times go first, then what still does not fit is cut, never wrapped.
 */
export function limitWarning(limits: readonly HomeLimit[], width: number): LimitSegment[] {
  const full = warningWith(limits, true);
  if (widthOf(full) <= width) return full;
  const short = warningWith(limits, false);
  return widthOf(short) <= width ? short : cut(short, Math.max(0, width));
}

/** The cells kept between the status text and the usage warning when they share the Sessions status row. */
export const STATUS_GAP = 2;
/** The cells the status text keeps, at least, beside the warning (a shorter text keeps its own width): below that the warning loses its reset times, then the text goes. */
export const STATUS_MIN = 12;

/** How the Sessions status row is shared: the cells the status text gets (0: it is dropped) and the warning to draw (empty: there is none). */
export interface StatusShare {
  left: number;
  warning: LimitSegment[];
}

/**
 * Shares one status row of `width` cells between a text that wants `wanted` cells (more than 0) and the usage warning. The text keeps what it wants
 * while the warning with its reset times fits beside it with `STATUS_GAP` cells between. Else the text is cut, down to `STATUS_MIN` cells (or its own
 * width when shorter). Then the warning drops its reset times, and the text may again have up to what is left. When even that leaves the text under
 * its minimum, the text is dropped (`left` is 0) and the warning is cut to the width as `limitWarning` does. With no warning the text gets the width.
 */
export function shareStatusRow(wanted: number, limits: readonly HomeLimit[], width: number): StatusShare {
  const full = warningWith(limits, true);
  if (full.length === 0) return { left: Math.min(wanted, Math.max(0, width)), warning: [] };
  const least = Math.min(wanted, STATUS_MIN);
  for (const warning of [full, warningWith(limits, false)]) {
    const room = width - widthOf(warning) - STATUS_GAP;
    if (room >= least) return { left: Math.min(wanted, room), warning };
  }
  return { left: 0, warning: limitWarning(limits, width) };
}
