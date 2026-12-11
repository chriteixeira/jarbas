import { ACCENT_COLOR, LIMIT_HIGH_COLOR } from "../components/accent.js";
import { DATE_WIDTH, formatDate, formatTime } from "./date.js";
import { FAILURE_COLOR } from "./row.js";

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
