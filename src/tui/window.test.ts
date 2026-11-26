import { describe, expect, it } from "vitest";
import { scrollTop } from "./window.js";

describe("scrollTop", () => {
  it("does not move while the selection stays inside the window", () => {
    expect(scrollTop(0, 0, 5, 20)).toBe(0);
    expect(scrollTop(0, 4, 5, 20)).toBe(0);
    expect(scrollTop(3, 5, 5, 20)).toBe(3);
  });

  it("moves down just enough when the selection leaves the bottom", () => {
    expect(scrollTop(0, 5, 5, 20)).toBe(1);
    expect(scrollTop(0, 12, 5, 20)).toBe(8);
  });

  it("moves up just enough when the selection leaves the top", () => {
    expect(scrollTop(8, 7, 5, 20)).toBe(7);
    expect(scrollTop(8, 0, 5, 20)).toBe(0);
  });

  it("never leaves empty rows at the bottom when there are enough rows", () => {
    expect(scrollTop(18, 19, 5, 20)).toBe(15);
    // The list shrank under the window, for example after a search.
    expect(scrollTop(10, 2, 5, 6)).toBe(1);
  });

  it("stays at 0 when every row fits", () => {
    expect(scrollTop(0, 3, 10, 4)).toBe(0);
    expect(scrollTop(5, 3, 10, 4)).toBe(0);
  });

  it("returns 0 when the window has no height or the list is empty", () => {
    expect(scrollTop(4, 6, 0, 20)).toBe(0);
    expect(scrollTop(4, 6, -3, 20)).toBe(0);
    expect(scrollTop(4, 0, 5, 0)).toBe(0);
  });

  it("treats a selection outside the list as its nearest row", () => {
    expect(scrollTop(0, 40, 5, 20)).toBe(15);
    expect(scrollTop(10, -2, 5, 20)).toBe(0);
  });

  it("works with a one-row window", () => {
    expect(scrollTop(0, 3, 1, 20)).toBe(3);
    expect(scrollTop(3, 2, 1, 20)).toBe(2);
  });
});
