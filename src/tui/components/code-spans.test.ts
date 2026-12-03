import { describe, expect, it } from "vitest";
import { fitCode, splitCode, visibleText } from "./code-spans.js";
import { cellWidth } from "../../text.js";

const plain = (text: string) => ({ text, code: false });
const code = (text: string) => ({ text, code: true });

describe("splitCode", () => {
  it("splits a line into plain and code segments, without the backticks", () => {
    expect(splitCode("runs `claude --version` at start")).toEqual([plain("runs "), code("claude --version"), plain(" at start")]);
    expect(splitCode("`codex` first")).toEqual([code("codex"), plain(" first")]);
    expect(splitCode("ends with `code`")).toEqual([plain("ends with "), code("code")]);
    expect(splitCode("`a` and `b`")).toEqual([code("a"), plain(" and "), code("b")]);
  });

  it("leaves a line without backticks as one plain segment, and an empty line as none", () => {
    expect(splitCode("no code here")).toEqual([plain("no code here")]);
    expect(splitCode("")).toEqual([]);
  });

  it("treats an unpaired backtick, and the rest of the line, as plain, and keeps the character", () => {
    expect(splitCode("one ` only")).toEqual([plain("one ` only")]);
    expect(splitCode("`a` then ` rest `")).toEqual([code("a"), plain(" then "), code(" rest ")]);
    expect(splitCode("`a` then `unpaired")).toEqual([code("a"), plain(" then `unpaired")]);
  });

  it("shows nothing for an empty pair of backticks", () => {
    expect(splitCode("a``b")).toEqual([plain("a"), plain("b")]);
    expect(splitCode("``")).toEqual([]);
  });
});

describe("visibleText", () => {
  it("is the text without the backticks of its spans, and counts as the line's width", () => {
    expect(visibleText("runs `claude --version` at start")).toBe("runs claude --version at start");
    expect(cellWidth(visibleText("`ab`"))).toBe(2);
    expect(visibleText("one ` only")).toBe("one ` only");
  });
});

describe("fitCode", () => {
  it("keeps every segment when the visible text fits, even when the line with its backticks would not", () => {
    expect(fitCode("a `bcd` e", 7)).toEqual([plain("a "), code("bcd"), plain(" e")]);
  });

  it("cuts the visible text with the cut mark, the colour wrapping what is left", () => {
    expect(fitCode("a `bcd` e", 5)).toEqual([plain("a "), code("bc"), plain("…")]);
    expect(fitCode("a `bcd` e", 3)).toEqual([plain("a "), plain("…")]);
    expect(fitCode("`bcd`", 2)).toEqual([code("b"), plain("…")]);
  });

  it("is never wider than the width, whatever the width, and empty for none", () => {
    for (let width = 0; width <= 12; width += 1) {
      const text = fitCode("run `codex --version` now", width).map((segment) => segment.text).join("");
      expect(cellWidth(text), `width ${String(width)}`).toBeLessThanOrEqual(width);
    }
    expect(fitCode("`ab`", 0)).toEqual([]);
  });
});
