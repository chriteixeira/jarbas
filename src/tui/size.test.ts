import { describe, expect, it } from "vitest";
import { formatSize } from "./size.js";

const KB = 1024;
const MB = 1024 ** 2;
const GB = 1024 ** 3;

describe("formatSize", () => {
  it.each([
    [0, "0 B"], [1, "1 B"], [812, "812 B"], [1023, "1023 B"],
    [KB, "1.0 KB"], [KB + 51, "1.0 KB"], [KB + 52, "1.1 KB"], [14540, "14.2 KB"],
    [MB - 52, "1023.9 KB"], [MB - 51, "1.0 MB"], [MB - 1, "1.0 MB"], [MB, "1.0 MB"], [1468006, "1.4 MB"],
    [GB - 1, "1.00 GB"], [GB, "1.00 GB"], [2480343613, "2.31 GB"], [1024 * GB, "1024.00 GB"],
  ])("shows %i bytes as %s", (bytes, expected) => {
    expect(formatSize(bytes)).toBe(expected);
  });

  it("chooses the unit after rounding, so no size reads 1024.0 of a smaller unit", () => {
    for (const bytes of [MB - 1, MB - 51, GB - 1, GB - 52429]) expect(formatSize(bytes)).not.toMatch(/^1024\.0 /);
  });

  it.each([-1, -0.5, NaN, Infinity, -Infinity])("gives a dash for %s", (bytes) => {
    expect(formatSize(bytes)).toBe("-");
  });
});
