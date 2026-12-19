import { describe, expect, it } from "vitest";
import { AREAS, areaForDigit } from "./areas.js";

describe("AREAS", () => {
  it("lists Sessions as 1, MCP servers as 2, Skills as 3, Settings as 4, and Restore as 5, each with its own number, at most nine", () => {
    expect(AREAS.map((area) => [area.number, area.id, area.label])).toEqual([[1, "sessions", "Sessions"], [2, "mcp", "MCP servers"], [3, "skills", "Skills"], [4, "settings", "Settings"], [5, "restore", "Restore"]]);
    expect(new Set(AREAS.map((area) => area.number)).size).toBe(AREAS.length);
    expect(AREAS.length).toBeLessThanOrEqual(9);
  });
});

describe("areaForDigit", () => {
  it("finds the area of a single digit that is an area number", () => {
    expect(areaForDigit("1")?.id).toBe("sessions");
    expect(areaForDigit("2")?.id).toBe("mcp");
    expect(areaForDigit("3")?.id).toBe("skills");
    expect(areaForDigit("4")?.id).toBe("settings");
    expect(areaForDigit("5")?.id).toBe("restore");
  });

  it.each([["a digit with no area", "6"], ["zero", "0"], ["a paste of two digits", "12"], ["a letter", "a"], ["empty", ""]])("finds nothing for %s", (_name, input) => {
    expect(areaForDigit(input)).toBeUndefined();
  });
});
