import { describe, expect, it } from "vitest";
import { cleanText, cleanTitle, echoesFirstPrompt, isoFromMilliseconds } from "./text.js";

describe("cleanTitle", () => {
  it("cleans a title and keeps one that differs from the prompt", () => {
    expect(cleanTitle("  Auth\u001b[31m refactor\u0007 ", "Fix the login bug")).toBe("Auth refactor");
  });

  it("drops a title that is empty after cleaning, or missing", () => {
    expect(cleanTitle(" \u200b\u0007 ", "prompt")).toBeUndefined();
    expect(cleanTitle(undefined, "prompt")).toBeUndefined();
  });

  it("drops a title that echoes the prompt, in either direction, ignoring case and a trailing ellipsis", () => {
    expect(cleanTitle("Fix the login bug", "fix THE login   bug")).toBeUndefined();
    expect(cleanTitle("Fix the login...", "Fix the login bug in the callback")).toBeUndefined();
    expect(cleanTitle("Fix the login bug in the callback", "Fix the login")).toBeUndefined();
  });

  it("keeps the title when there is no prompt to compare with", () => {
    expect(cleanTitle("Auth refactor", undefined)).toBe("Auth refactor");
    expect(cleanTitle("Auth refactor", "")).toBe("Auth refactor");
  });
});

describe("echoesFirstPrompt", () => {
  it("is false when either side is empty", () => {
    expect(echoesFirstPrompt("", "x")).toBe(false);
    expect(echoesFirstPrompt("x", undefined)).toBe(false);
  });
});

describe("isoFromMilliseconds", () => {
  it("converts, and rejects what the catalog would reject", () => {
    expect(isoFromMilliseconds(Date.parse("2026-11-17T10:00:00.000Z"))).toBe("2026-11-17T10:00:00.000Z");
    for (const bad of [undefined, NaN, Infinity, 8.64e15, -8.64e15]) expect(isoFromMilliseconds(bad)).toBeUndefined();
  });
});

describe("cleanText", () => {
  it("caps at 200 units by default and at the given maximum", () => {
    expect(cleanText("a".repeat(250))).toHaveLength(200);
    expect(cleanText("abcdef", 3)).toBe("abc");
  });

  it("removes control sequences and characters, collapses whitespace, and trims", () => {
    expect(cleanText("\u001b[31mred\u001b[0m\u0007 \n\n text‮​")).toBe("red text");
    expect(cleanText("line1 line2\r\nline3")).toBe("line1 line2 line3");
  });

  it("caps at 200 units without splitting a surrogate pair", () => {
    expect(cleanText("a".repeat(250))).toHaveLength(200);
    const capped = cleanText("a".repeat(199) + "\u{1F600}");
    expect(capped).toBe("a".repeat(199));
    expect(cleanText("\u{1F600}".repeat(150))).toBe("\u{1F600}".repeat(100));
  });

  it("returns an empty string when nothing visible is left", () => {
    expect(cleanText(" ​\n\t ")).toBe("");
  });
});
