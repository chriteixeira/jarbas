import type { Area } from "./areas.js";
import { ART_WIDTH } from "./terminal-art.js";
import { cellWidth, fit } from "./text.js";

/** The one fixed line under the version. */
export const HOME_TAGLINE = "Find and open your coding agent sessions.";

/** Columns of space before every line of Home, the same as the key hint line's indent. Home is drawn between the two. */
export const HOME_INDENT = " ";
/** Cells between the art and the text beside it. */
export const ART_GAP = "  ";
/** The art line (from 0) that the title is drawn beside, and the tagline on the one after it. */
export const TITLE_ART_ROW = 1;
/** Lines of the title text: the title and the tagline. */
export const TITLE_LINES = 2;

/** The title: the name and Mirante's version. */
export function titleText(version: string): string {
  return `Mirante ${version}`;
}

/** The text beside the art, whole: the title line and the tagline. */
export function titleLines(version: string): readonly [string, string] {
  return [titleText(version), HOME_TAGLINE];
}

/** The cells the art and the text beside it need on a line, indent included. When the width is less, the art is the one dropped. */
export function artLineWidth(version: string): number {
  return cellWidth(HOME_INDENT) + ART_WIDTH + cellWidth(ART_GAP) + Math.max(...titleLines(version).map(cellWidth));
}

/** The dim detail of the Sessions area: how many sessions the catalog holds that are not marked missing. */
export function sessionsDetail(count: number): string {
  return `${String(count)} ${count === 1 ? "session" : "sessions"}`;
}

/** One area line as three runs: the lead (marker, number, label; inverted when selected), the padding, and the dim detail. */
export interface AreaLine {
  lead: string;
  gap: string;
  detail: string;
}

/**
 * One line of the areas, `width` cells wide at most: `> 1 Sessions` with the marker `> ` on the selected one, then the detail at the
 * right edge. When the detail does not fit it is dropped, and when the lead does not fit it is cut; a line is never wrapped.
 */
export function areaLine(area: Area, selected: boolean, detail: string, width: number): AreaLine {
  const lead = `${selected ? "> " : "  "}${String(area.number)} ${area.label}`;
  const room = width - cellWidth(lead) - cellWidth(detail);
  if (detail === "" || room < 2) return { lead: fit(lead, width, false), gap: "", detail: "" };
  return { lead, gap: " ".repeat(room), detail };
}
