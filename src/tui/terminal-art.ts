/** The colour of the left, taller slope: the light green of the logo. */
export const SLOPE_LEFT = "#6FA86A";
/** The colour of the right, front slope: the dark green of the logo. */
export const SLOPE_RIGHT = "#3C7A4C";

/** A run of art text. No colour means the terminal's own. */
export interface ArtSegment {
  text: string;
  color?: string;
}

const left = (text: string): ArtSegment => ({ text, color: SLOPE_LEFT });
const right = (text: string): ArtSegment => ({ text, color: SLOPE_RIGHT });
const blank = (width: number): ArtSegment => ({ text: " ".repeat(width) });

/**
 * The Home screen's art: a mountain, two slopes, in plain ASCII so it reads everywhere and with no colour at all. Lines of coloured
 * segments, so the drawing and the colours are changed here and nowhere else. Every line is padded to the same width, so the text
 * drawn beside it lines up.
 */
export const HOME_ART: readonly (readonly ArtSegment[])[] = [
  [blank(8), left("/\\"), blank(9)],
  [blank(7), left("/  \\"), blank(3), right("/\\"), blank(3)],
  [blank(6), left("/    \\"), blank(1), right("/  \\"), blank(2)],
  [blank(5), left("/"), blank(6), right("/    \\"), blank(1)],
  [blank(4), left("/"), blank(6), right("/      \\")],
];

const textOf = (line: readonly ArtSegment[]): string => line.map((segment) => segment.text).join("");

/** The art without its colours: what a terminal with none shows. */
export const HOME_ART_TEXT: readonly string[] = HOME_ART.map(textOf);

/** Cells of every art line. */
export const ART_WIDTH: number = Math.max(...HOME_ART_TEXT.map((line) => line.length));
/** Lines of the art. */
export const ART_HEIGHT: number = HOME_ART.length;
