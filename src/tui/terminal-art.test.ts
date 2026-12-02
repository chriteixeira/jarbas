import { describe, expect, it } from "vitest";
import { ART_HEIGHT, ART_WIDTH, HOME_ART, HOME_ART_TEXT, SLOPE_LEFT, SLOPE_RIGHT } from "./terminal-art.js";

describe("the Home art", () => {
  it("is the mountain from the spec, in plain ASCII, once the padding is taken off", () => {
    expect(HOME_ART_TEXT.map((line) => line.trimEnd())).toEqual([
      "        /\\",
      "       /  \\   /\\",
      "      /    \\ /  \\",
      "     /      /    \\",
      "    /      /      \\",
    ]);
    for (const line of HOME_ART_TEXT) expect(line).toMatch(/^[ /\\]+$/);
  });

  it("is 5 lines of the same width, so the text beside it lines up", () => {
    expect(ART_HEIGHT).toBe(5);
    expect(ART_WIDTH).toBe(19);
    for (const line of HOME_ART_TEXT) expect(line).toHaveLength(ART_WIDTH);
  });

  it("takes its two colours from the logo: the light green for the left slope, the dark green for the right one, and nothing else", () => {
    expect([SLOPE_LEFT, SLOPE_RIGHT]).toEqual(["#6FA86A", "#3C7A4C"]);
    const colours = new Set(HOME_ART.flatMap((line) => line.map((segment) => segment.color)));
    expect(colours).toEqual(new Set([SLOPE_LEFT, SLOPE_RIGHT, undefined]));
  });

  it("colours only the slope characters: every space is uncoloured, and each slope's text is only slashes", () => {
    for (const segment of HOME_ART.flat()) {
      if (segment.color === undefined) expect(segment.text, "an uncoloured segment is padding").toMatch(/^ +$/);
      else expect(segment.text, "a coloured segment is a slope").toMatch(/^[/\\ ]+$/);
    }
  });
});
