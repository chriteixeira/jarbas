/** Width of a formatted date, in characters. */
export const DATE_WIDTH = 14;

const BLANK = " ".repeat(DATE_WIDTH);

interface Fields {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? "";
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** The calendar fields of a moment as seen in a time zone (the system zone when it is undefined). */
function fieldsIn(moment: Date, timeZone: string | undefined): Fields {
  const parts = formatterFor(timeZone).formatToParts(moment);
  const read = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour"), minute: read("minute") };
}

const two = (value: number): string => String(value).padStart(2, "0");

/**
 * A date as `dd/MM/yy HH:mm`, always 14 characters: `24/11/26 14:30`. The day, month, two digit
 * year, hour (24 hour clock), and minute are zero padded and shown in `timeZone` (default: the
 * system zone), so a session near midnight follows the user's clock. An unparseable date, or a time
 * zone the runtime does not know, gives 14 spaces and never throws.
 */
export function formatDate(iso: string, timeZone?: string): string {
  const moment = new Date(iso);
  if (Number.isNaN(moment.getTime())) return BLANK;
  try {
    const { year, month, day, hour, minute } = fieldsIn(moment, timeZone);
    if ([year, month, day, hour, minute].some(Number.isNaN)) return BLANK;
    return `${two(day)}/${two(month)}/${two(year % 100)} ${two(hour)}:${two(minute)}`;
  } catch {
    return BLANK;
  }
}

/** The time of day of a moment as `HH:mm` in `timeZone` (the system zone when it is undefined), or an empty string for one that cannot be read. */
export function formatTime(iso: string, timeZone?: string): string {
  const date = formatDate(iso, timeZone);
  return date.trim() === "" ? "" : date.slice(DATE_WIDTH - "HH:mm".length);
}
