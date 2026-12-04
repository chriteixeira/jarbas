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

/** The divider between an area's number and its label: drawn in `DIVIDER_COLOR`, the only part of the line with its own colour besides the dim detail. */
export const AREA_DIVIDER = "·";

/**
 * One area line as runs: the lead (`1 · Sessions`, the screen puts the mark before it and inverts both when selected) split in three where the divider
 * is (`head` is the number and its space, `divider`, `tail` is the space and the label), so the divider can have its own colour; `head + divider + tail` is
 * `lead`. Then the padding and the dim detail.
 */
interface AreaLine {
  lead: string;
  head: string;
  divider: string;
  tail: string;
  gap: string;
  detail: string;
}

function areaRuns(lead: string, numberWidth: number): Pick<AreaLine, "lead" | "head" | "divider" | "tail"> {
  const dividerAt = numberWidth + 1;
  return { lead, head: lead.slice(0, dividerAt), divider: lead.slice(dividerAt, dividerAt + 1), tail: lead.slice(dividerAt + 1) };
}

/**
 * One line of the areas, `width` cells wide at most (the room after the two columns of the mark): `1 · Sessions` (number, divider, label), then the detail at the
 * right edge. When the detail does not fit it is dropped, and when the lead does not fit it is cut; a line is never wrapped.
 */
export function areaLine(area: Area, detail: string, width: number): AreaLine {
  const number = String(area.number);
  const lead = `${number} ${AREA_DIVIDER} ${area.label}`;
  const room = width - cellWidth(lead) - cellWidth(detail);
  if (detail === "" || room < 2) return { ...areaRuns(fit(lead, width, false), number.length), gap: "", detail: "" };
  return { ...areaRuns(lead, number.length), gap: " ".repeat(room), detail };
}
