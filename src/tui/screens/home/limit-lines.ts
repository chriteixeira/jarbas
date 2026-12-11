import type { AccountResult } from "../../../inventory/account/account-read.js";
import type { AccountProvider, UsageWindow } from "../../../providers/account.js";
import { cellWidth, fit } from "../../../text.js";
import { formatTime } from "../../lib/date.js";
import { FIVE_HOURS_MINS, WEEK_MINS, limitLevel, resetText } from "../../lib/limits.js";
import type { LimitLevel } from "../../lib/limits.js";
import { cliName } from "../../lib/row.js";

/** The fixed words of the usage limit lines on Home. A line is built from these, numbers, and times only: never an email, an organisation, or provider text. */
export const LIMIT_LINE_TEXTS = {
  /** The short names of the two windows Home shows. */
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

/** One window as Home shows it: its short name, the share used, its level (for the colour), and when it resets, when known. */
export interface HomeLimitWindow {
  label: string;
  percent: number;
  level: LimitLevel;
  reset?: string;
}

/** One CLI's limit line: its windows, when they were read (`HH:mm`), and when a refresh failed over them (`HH:mm`), if one did. */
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
 * One CLI's line on Home, or undefined when there is nothing to show: no account read (yet, or the read failed with nothing read before), or no
 * five-hour or weekly window. The windows come in the order the CLI gave them.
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

/** A piece of a drawn line: plain, a share used in its level's colour, dim (the read time), or red (the failed refresh). */
export interface LimitSegment {
  text: string;
  level?: LimitLevel;
  dim?: boolean;
  failed?: boolean;
}

/** Which optional parts a line keeps: the reset times, and the read time. The failed refresh is never dropped. */
interface Keep {
  resets: boolean;
  read: boolean;
}

function windowSegments(window: HomeLimitWindow, keep: Keep): LimitSegment[] {
  return [{ text: `${window.label} ` }, { text: LIMIT_LINE_TEXTS.share(window.percent), level: window.level }, ...(keep.resets && window.reset !== undefined ? [{ text: LIMIT_LINE_TEXTS.reset(window.reset) }] : [])];
}

function segmentsWith(limit: HomeLimit, nameWidth: number, keep: Keep): LimitSegment[] {
  const sep: LimitSegment = { text: LIMIT_LINE_TEXTS.separator };
  const windows = limit.windows.flatMap((window, index) => [...(index > 0 ? [sep] : []), ...windowSegments(window, keep)]);
  const read: LimitSegment[] = keep.read && limit.read !== undefined ? [sep, { text: LIMIT_LINE_TEXTS.read(limit.read), dim: true }] : [];
  const failed: LimitSegment[] = limit.failed === undefined ? [] : [sep, { text: LIMIT_LINE_TEXTS.refreshFailed(limit.failed), failed: true }];
  const name = cliName(limit.provider);
  return [{ text: name + " ".repeat(Math.max(0, nameWidth - cellWidth(name))) + LIMIT_LINE_TEXTS.gap }, ...windows, ...read, ...failed];
}

const widthOf = (segments: readonly LimitSegment[]): number => segments.reduce((total, segment) => total + cellWidth(segment.text), 0);

/** Cuts the segments to `width` cells, the last one shown ending in an ellipsis when it was cut. */
function cut(segments: readonly LimitSegment[], width: number): LimitSegment[] {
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

/**
 * The pieces of one CLI's line, at most `width` cells: the CLI's full name padded to `nameWidth`, each window's short name and share (the share in its
 * level's colour), when each resets, when the numbers were read (dim), and in red when a refresh failed over them. When the line is too wide the
 * read time goes first (the reset times matter most when a window is full), then the reset times in its place, then both; the failed refresh is
 * kept. What still does not fit is cut, never wrapped.
 */
export function limitSegments(limit: HomeLimit, nameWidth: number, width: number): LimitSegment[] {
  const tries: Keep[] = [{ resets: true, read: true }, { resets: true, read: false }, { resets: false, read: true }, { resets: false, read: false }];
  for (const keep of tries) {
    const segments = segmentsWith(limit, nameWidth, keep);
    if (widthOf(segments) <= width) return segments;
  }
  return cut(segmentsWith(limit, nameWidth, { resets: false, read: false }), Math.max(0, width));
}

/** The width of the name column: the widest full name of the CLIs shown. */
export const nameColumn = (limits: readonly HomeLimit[]): number => Math.max(0, ...limits.map((limit) => cellWidth(cliName(limit.provider))));
