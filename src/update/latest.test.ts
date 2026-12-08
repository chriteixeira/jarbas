import { describe, expect, it } from "vitest";
import { MAX_RECORD_CHARS, isNewer, parseLatest } from "./latest.js";

describe("parseLatest", () => {
  it("takes only the version of a good record", () => {
    expect(parseLatest(JSON.stringify({ name: "jarbas", version: "0.0.2", dist: { tarball: "https://example.invalid/x.tgz" } }))).toBe("0.0.2");
    expect(parseLatest(JSON.stringify({ version: "12.345.6789" }))).toBe("12.345.6789");
  });

  it.each([
    ["a prerelease", JSON.stringify({ version: "0.1.0-beta.1" })],
    ["build metadata", JSON.stringify({ version: "0.1.0+build" })],
    ["a v prefix", JSON.stringify({ version: "v0.1.0" })],
    ["two numbers", JSON.stringify({ version: "0.1" })],
    ["four numbers", JSON.stringify({ version: "0.1.0.1" })],
    ["spaces", JSON.stringify({ version: " 0.1.0" })],
    ["a terminal control", JSON.stringify({ version: "0.1.0\u001b[31m" })],
    ["a number too big to compare exactly", JSON.stringify({ version: "99999999999999999.0.0" })],
    ["a version that is not text", JSON.stringify({ version: 2 })],
    ["no version", JSON.stringify({ name: "jarbas" })],
    ["an array", JSON.stringify(["0.1.0"])],
    ["null", "null"],
    ["garbage", "<html>not json</html>"],
    ["an empty text", ""],
  ])("gives undefined for %s", (_name, text) => {
    expect(parseLatest(text)).toBeUndefined();
  });

  it("does not parse a huge body, even a valid record", () => {
    const huge = JSON.stringify({ version: "0.1.0", padding: "x".repeat(MAX_RECORD_CHARS) });
    expect(parseLatest(huge)).toBeUndefined();
  });
});

describe("isNewer", () => {
  it.each([
    ["0.0.2", "0.0.1", true],
    ["0.1.0", "0.0.9", true],
    ["1.0.0", "0.99.99", true],
    ["0.0.10", "0.0.9", true], // As numbers, not as text.
    ["0.0.1", "0.0.1", false],
    ["0.0.1", "0.0.2", false],
    ["0.9.0", "0.10.0", false],
    ["0.0.2-beta", "0.0.1", false],
    ["0.0.2", "garbage", false],
  ])("%s newer than %s: %s", (candidate, current, expected) => {
    expect(isNewer(candidate, current)).toBe(expected);
  });
});
