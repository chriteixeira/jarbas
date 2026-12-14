import { AREAS } from "../../lib/areas.js";
import type { Area } from "../../lib/areas.js";
import { OPTION_LABELS } from "../../lib/option-labels.js";
import type { SetupOption } from "../../../config/setup.js";
import type { UpdateNotice } from "../../../update/check.js";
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

/**
 * The dim detail of the Sessions area: how many sessions the catalog holds that are not marked missing, in parentheses: `(15)`. When at least one of
 * them runs right now it says how many too: `(15, 3 running)`.
 */
export function sessionsDetail(count: number, running = 0): string {
  return running > 0 ? `(${String(count)}, ${String(running)} running)` : `(${String(count)})`;
}

/** The divider between an area's number and its label: drawn in `DIVIDER_COLOR`, the only part of the line with its own colour besides the dim detail. */
export const AREA_DIVIDER = "·";

/**
 * One area line as runs: the lead (`1 · Sessions`, the screen puts the mark before it and inverts both when selected) split in three where the divider
 * is (`head` is the number and its space, `divider`, `tail` is the space and the label), so the divider can have its own colour; `head + divider + tail` is
 * `lead`. Then the one space and the dim detail.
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

/** The space between the label and the detail. */
const DETAIL_GAP = " ";

/**
 * One line of the areas, `width` cells wide at most (the room after the two columns of the mark): `1 · Sessions` (number, divider, label), then one space and the
 * detail right after the label. When the detail does not fit it is dropped, and when the lead does not fit it is cut; a line is never wrapped.
 */
export function areaLine(area: Area, detail: string, width: number): AreaLine {
  const number = String(area.number);
  const lead = `${number} ${AREA_DIVIDER} ${area.label}`;
  const fits = cellWidth(lead) + DETAIL_GAP.length + cellWidth(detail) <= width;
  if (detail === "" || !fits) return { ...areaRuns(fit(lead, width, false), number.length), gap: "", detail: "" };
  return { ...areaRuns(lead, number.length), gap: DETAIL_GAP, detail };
}

/** The update line's words: the newer version, and the command that installs it when Jarbas knows how it was installed. Each is at most 78 characters for a realistic version. */
export const UPDATE_TEXTS = {
  available: (version: string): string => `Jarbas ${version} is available.`,
  withCommand: (version: string, command: string): string => `Jarbas ${version} is available. Update: ${command}`,
} as const;

/** The update line on Home: `Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest`, or the first sentence alone for a source clone. */
export function updateLine(notice: UpdateNotice): string {
  return notice.command === undefined ? UPDATE_TEXTS.available(notice.version) : UPDATE_TEXTS.withCommand(notice.version, notice.command);
}

/**
 * The words of the line that says, once, that an update added options that are on for a setup saved before them. The options are named with their
 * Setup labels when the sentence fits the line, counted when it does not.
 */
const NEW_OPTIONS_TEXTS = {
  named: (labels: string, area: string): string => `New and enabled: ${labels}. Check ${area} for details.`,
  counted: (count: number, area: string): string => `${count} new options added and enabled. Check ${area} for details.`,
} as const;

/** The widest line that is whole at 80 columns with the indent. */
const NEW_OPTIONS_MAX = 78;

/** The name of Settings as Home lists it. */
function settingsLabel(): string {
  return AREAS.find((area) => area.id === "settings")?.label ?? "";
}

/** The line on Home: `New and enabled: Show usage limits. Check Settings for details.` With more options than fit: `3 new options added and enabled. ...`. */
export function newOptionsLine(options: readonly SetupOption[]): string {
  const named = NEW_OPTIONS_TEXTS.named(options.map((option) => OPTION_LABELS[option]).join(", "), settingsLabel());
  return named.length <= NEW_OPTIONS_MAX ? named : NEW_OPTIONS_TEXTS.counted(options.length, settingsLabel());
}
