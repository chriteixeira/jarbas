import { describe, expect, it } from "vitest";
import { AREAS, areaForDigit } from "./areas.js";

describe("AREAS", () => {
  it("lists Sessions as 1 and MCP servers as 2, each with its own number, at most nine", () => {
    expect(AREAS.map((area) => [area.number, area.id, area.label])).toEqual([[1, "sessions", "Sessions"], [2, "mcp", "MCP servers"]]);
    expect(new Set(AREAS.map((area) => area.number)).size).toBe(AREAS.length);
    expect(AREAS.length).toBeLessThanOrEqual(9);
  });
});

describe("areaForDigit", () => {
  it("finds the area of a single digit that is an area number", () => {
    expect(areaForDigit("1")?.id).toBe("sessions");
    expect(areaForDigit("2")?.id).toBe("mcp");
  });

  it.each([["a digit with no area", "3"], ["zero", "0"], ["a paste of two digits", "12"], ["a letter", "a"], ["empty", ""]])("finds nothing for %s", (_name, input) => {
    expect(areaForDigit(input)).toBeUndefined();
  });
});
