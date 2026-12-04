import { cellWidth } from "../../text.js";
import { INDENT } from "../lib/indent.js";
import { ACCENT_COLOR } from "./accent.js";

/** The colour of the wordmark: the light green of the logo, the same as the accent. */
export const WORDMARK_COLOR = ACCENT_COLOR;

/**
 * The Home screen's wordmark: `JARBAS` in two lines of block characters, which read in any terminal font and with no colour at all.
 * Both lines are the same width, so the version drawn beside the last one lines up with a fixed gap.
 */
export const HOME_ART: readonly string[] = [
  "  █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
  "█▄█ █▀█ █▀▄ █▄█ █▀█ ▄█",
];

/** Cells of every wordmark line. */
export const ART_WIDTH: number = Math.max(...HOME_ART.map((line) => line.length));
/** Lines of the whole art header: the wordmark and the tagline under it. */
export const ART_HEIGHT: number = HOME_ART.length + 1;

/** The one fixed line under the version. */
export const HOME_TAGLINE = "Find your sessions and keep an eye on your coding agents.";

/** Cells between the wordmark and the version beside it. */
export const ART_GAP = "  ";

/** The cells the art header needs on its widest line (the wordmark with the version, or the tagline), indent included. When the width is less, the art is the one dropped. */
export function artLineWidth(version: string): number {
  return cellWidth(INDENT) + Math.max(ART_WIDTH + cellWidth(ART_GAP) + cellWidth(version), cellWidth(HOME_TAGLINE));
}
