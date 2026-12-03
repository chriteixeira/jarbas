import { describe, expect, it } from "vitest";
import { appendTyped, deleteLast } from "./query.js";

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
