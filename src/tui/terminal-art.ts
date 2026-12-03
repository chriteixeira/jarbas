/** The colour of the wordmark: the light green of the logo. */
export const WORDMARK_COLOR = "#6FA86A";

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
