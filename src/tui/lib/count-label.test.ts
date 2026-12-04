import { describe, expect, it } from "vitest";
import { countLabel } from "./count-label.js";

describe("countLabel", () => {
  it("says the singular for exactly one and the plural for every other count, zero included", () => {
    expect(countLabel(1, "server")).toBe("1 server");
    expect(countLabel(4, "server")).toBe("4 servers");
    expect(countLabel(12, "skill")).toBe("12 skills");
    expect(countLabel(0, "skill")).toBe("0 skills");
  });

  it("is safe for a count that is not a whole number or is negative", () => {
    expect(countLabel(Number.NaN, "server")).toBe("0 servers");
    expect(countLabel(-3, "server")).toBe("0 servers");
    expect(countLabel(1.9, "server")).toBe("1 server");
  });
});
