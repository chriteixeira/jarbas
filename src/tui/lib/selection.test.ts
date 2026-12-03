import { describe, expect, it } from "vitest";
import { moveSelection, resolveSelection } from "./selection.js";

describe("moveSelection", () => {
  it("moves down by one", () => {
    expect(moveSelection(2, 1, 5)).toBe(3);
  });

  it("moves up by one", () => {
    expect(moveSelection(2, -1, 5)).toBe(1);
  });

  it("stays on the first row when moving up from it", () => {
    expect(moveSelection(0, -1, 5)).toBe(0);
  });

  it("stays on the last row when moving down from it", () => {
    expect(moveSelection(4, 1, 5)).toBe(4);
  });

  it("stops at the ends when moving by a page", () => {
    expect(moveSelection(1, 10, 5)).toBe(4);
    expect(moveSelection(3, -10, 5)).toBe(0);
  });

  it("clamps an index that is already outside the list", () => {
    expect(moveSelection(9, 0, 5)).toBe(4);
    expect(moveSelection(-3, 0, 5)).toBe(0);
  });

  it("returns 0 for an empty list", () => {
    expect(moveSelection(0, 1, 0)).toBe(0);
    expect(moveSelection(3, -1, 0)).toBe(0);
  });
});

describe("resolveSelection", () => {
  it("follows the remembered session to its new row", () => {
    expect(resolveSelection({ id: "b", index: 1 }, ["c", "a", "b"])).toBe(2);
  });

  it("falls back to the remembered row, clamped, when the session is no longer shown", () => {
    expect(resolveSelection({ id: "gone", index: 1 }, ["a", "b", "c"])).toBe(1);
    expect(resolveSelection({ id: "gone", index: 7 }, ["a", "b"])).toBe(1);
  });

  it("uses the row when no session is remembered", () => {
    expect(resolveSelection({ index: 2 }, ["a", "b", "c"])).toBe(2);
  });

  it("returns 0 for an empty list", () => {
    expect(resolveSelection({ id: "a", index: 3 }, [])).toBe(0);
  });
});
