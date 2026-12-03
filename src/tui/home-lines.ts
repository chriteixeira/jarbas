import type { Area } from "./areas.js";
import { ART_WIDTH } from "./terminal-art.js";
import { cellWidth, fit } from "../text.js";
import { INDENT } from "./indent.js";

/** The one fixed line under the version. */
export const HOME_TAGLINE = "Find your sessions and keep an eye on your coding agents.";

/** Cells between the wordmark and the version beside it. */
export const ART_GAP = "  ";
/** Lines of the title text: the title and the tagline. */
export const TITLE_LINES = 2;

/** The title: the name and Jarbas's version. */
export function titleText(version: string): string {
  return `Jarbas ${version}`;
}

/** The title text without the art, whole: the title line and the tagline. */
export function titleLines(version: string): readonly [string, string] {
  return [titleText(version), HOME_TAGLINE];
}

/** The cells the art header needs on its widest line (the wordmark with the version, or the tagline), indent included. When the width is less, the art is the one dropped. */
export function artLineWidth(version: string): number {
  return cellWidth(INDENT) + Math.max(ART_WIDTH + cellWidth(ART_GAP) + cellWidth(version), cellWidth(HOME_TAGLINE));
}

/** The dim detail of the Sessions area: how many sessions the catalog holds that are not marked missing. */
export function sessionsDetail(count: number): string {
  return `${String(count)} ${count === 1 ? "session" : "sessions"}`;
}

/** One area line as three runs: the lead (marker, number, label; inverted when selected), the padding, and the dim detail. */
interface AreaLine {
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
