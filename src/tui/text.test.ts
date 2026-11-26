import { describe, expect, it } from "vitest";
import { appendTyped, cellWidth, deleteLast, fit, fitStart, printable } from "./text.js";

describe("printable", () => {
  it("keeps ordinary text, accents, and wide characters", () => {
    expect(printable("Fix login: ação 日本 🚀")).toBe("Fix login: ação 日本 🚀");
  });

  it("replaces escape, other C0 and C1 controls, bidi overrides, and line separators", () => {
    expect(printable("a\u001B[31mb\u0007c\u009Bd‮e f\nx\ty")).toBe("a�[31mb�c�d�e�f�x�y");
  });
});

describe("appendTyped", () => {
  it("appends typed text", () => {
    expect(appendTyped("lo", "g")).toBe("log");
    expect(appendTyped("", "pasted text")).toBe("pasted text");
  });

  it("drops control characters and keeps the visible rest", () => {
    expect(appendTyped("a", "\u001B[200~b\tc\r")).toBe("a[200~bc");
    expect(appendTyped("a", "\u0003")).toBe("a");
  });
});

describe("deleteLast", () => {
  it("removes the last character", () => {
    expect(deleteLast("login")).toBe("logi");
  });

  it("removes a whole astral character, not half of it", () => {
    expect(deleteLast("a🚀")).toBe("a");
  });

  it("leaves an empty query empty", () => {
    expect(deleteLast("")).toBe("");
  });
});

describe("cellWidth", () => {
  it("counts wide characters as two cells and combining marks as none", () => {
    expect(cellWidth("abc")).toBe(3);
    expect(cellWidth("日本")).toBe(4);
    expect(cellWidth("e\u0301")).toBe(1);
  });
});

describe("fit", () => {
  it("pads short text to the width", () => {
    expect(fit("ab", 5)).toBe("ab   ");
  });

  it("cuts long text with an ellipsis, to exactly the width", () => {
    expect(fit("abcdefgh", 5)).toBe("abcd…");
  });

  it("does not split a wide character across the cut", () => {
    expect(fit("日本語日本語", 6, false)).toBe("日本…");
    expect(fit("日本語日本語", 6)).toBe("日本… ");
    expect(cellWidth(fit("日本語日本語", 6))).toBe(6);
  });

  it("leaves the end alone without padding when asked", () => {
    expect(fit("ab", 5, false)).toBe("ab");
  });

  it("gives nothing for a width of zero or less", () => {
    expect(fit("abc", 0)).toBe("");
    expect(fit("abc", -3)).toBe("");
  });
});

describe("fitStart", () => {
  it("keeps text that fits", () => {
    expect(fitStart("~/work/app", 10)).toBe("~/work/app");
    expect(fitStart("", 3)).toBe("");
  });

  it("cuts from the start so the end stays visible", () => {
    expect(fitStart("~/project/chriteixeira/mirante", 12)).toBe("…ira/mirante");
    expect(fitStart("abc", 2)).toBe("…c");
    expect(fitStart("abc", 1)).toBe("…");
  });

  it("gives nothing for a width of 0 or less", () => {
    expect(fitStart("abc", 0)).toBe("");
    expect(fitStart("abc", -3)).toBe("");
  });

  it("counts wide characters as two cells and never goes over the width", () => {
    expect(fitStart("日本語の道", 6)).toBe("…の道");
    expect(fitStart("日本語の道", 5)).toBe("…の道");
    expect(fitStart("日本語の道", 4)).toBe("…道");
    for (let width = 1; width <= 10; width += 1) expect(cellWidth(fitStart("日本語の道abc", width))).toBeLessThanOrEqual(width);
  });
});
