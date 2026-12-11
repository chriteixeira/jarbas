import { cellWidth } from "../../../text.js";
import { LIMIT_LINE_TEXTS, cut, widthOf, windowSegments } from "../../lib/limits.js";
import type { HomeLimit, LimitSegment } from "../../lib/limits.js";
import { cliName } from "../../lib/row.js";

/** Which optional parts a line keeps: the reset times, and the read time. The failed refresh is never dropped. */
interface Keep {
  resets: boolean;
  read: boolean;
}

function segmentsWith(limit: HomeLimit, nameWidth: number, keep: Keep): LimitSegment[] {
  const sep: LimitSegment = { text: LIMIT_LINE_TEXTS.separator };
  const windows = limit.windows.flatMap((window, index) => [...(index > 0 ? [sep] : []), ...windowSegments(window, keep.resets)]);
  const read: LimitSegment[] = keep.read && limit.read !== undefined ? [sep, { text: LIMIT_LINE_TEXTS.read(limit.read), dim: true }] : [];
  const failed: LimitSegment[] = limit.failed === undefined ? [] : [sep, { text: LIMIT_LINE_TEXTS.refreshFailed(limit.failed), failed: true }];
  const name = cliName(limit.provider);
  return [{ text: name + " ".repeat(Math.max(0, nameWidth - cellWidth(name))) + LIMIT_LINE_TEXTS.gap }, ...windows, ...read, ...failed];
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
