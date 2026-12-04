import type { Area } from "../../lib/areas.js";
import { HOME_TAGLINE } from "../../components/terminal-art.js";
import { cellWidth, fit } from "../../../text.js";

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

/** The dim detail of the Sessions area: how many sessions the catalog holds that are not marked missing. */
export function sessionsDetail(count: number): string {
  return `${String(count)} ${count === 1 ? "session" : "sessions"}`;
}

/** One area line as three runs: the lead (number and label; the screen puts the mark before it and inverts both when selected), the padding, and the dim detail. */
interface AreaLine {
  lead: string;
  gap: string;
  detail: string;
}

/**
 * One line of the areas, `width` cells wide at most (the room after the two columns of the mark): `1 Sessions`, then the detail at the
 * right edge. When the detail does not fit it is dropped, and when the lead does not fit it is cut; a line is never wrapped.
 */
export function areaLine(area: Area, detail: string, width: number): AreaLine {
  const lead = `${String(area.number)} ${area.label}`;
  const room = width - cellWidth(lead) - cellWidth(detail);
  if (detail === "" || room < 2) return { lead: fit(lead, width, false), gap: "", detail: "" };
  return { lead, gap: " ".repeat(room), detail };
}
