import { describe, expect, it } from "vitest";
import { cellWidth } from "../../text.js";
import { ART_HEIGHT, ART_WIDTH, HOME_ART, WORDMARK_COLOR } from "./terminal-art.js";

describe("the Home art", () => {
  it("is the JARBAS wordmark from the spec, in two lines of block characters", () => {
    expect(HOME_ART).toEqual([
      "  █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      "█▄█ █▀█ █▀▄ █▄█ █▀█ ▄█",
    ]);
    for (const line of HOME_ART) expect(line).toMatch(/^[ █▄▀]+$/);
  });

  it("has lines of the same width in cells, so the version beside it lines up, and with the tagline the header is 3 lines", () => {
    expect(ART_WIDTH).toBe(22);
    for (const line of HOME_ART) expect(cellWidth(line)).toBe(ART_WIDTH);
    expect(ART_HEIGHT).toBe(3);
  });

  it("has one colour, the light green of the logo", () => {
    expect(WORDMARK_COLOR).toBe("#6FA86A");
  });
});
