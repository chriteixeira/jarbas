import { describe, expect, it } from "vitest";
import { VERSION_SCAN_CHARS, parseVersion } from "./version.js";

describe("parseVersion", () => {
  it.each([
    ["2.1.150 (Claude Code)\n", "2.1.150"],
    ["codex-cli 0.167.2\n", "0.167.2"],
    ["opencode v2.4.2\n", "2.4.2"],
    ["opencode v2.5.0-beta.3\n", "2.5.0-beta.3"],
    ["tool 1.2.3-rc1 extra 9.9.9", "1.2.3-rc1"],
    ["version: 10.20.30", "10.20.30"],
  ])("reads the first version of %j", (stdout, expected) => {
    expect(parseVersion(0, stdout)).toBe(expected);
  });

  it.each([null, 1, 2, 127])("is undefined for exit code %s, even when the output has a version", (code) => {
    expect(parseVersion(code, "opencode v2.4.2\n")).toBeUndefined();
  });

  it.each(["", "\n", "garbage", "v2", "2.4", "1.x.3", "opencode"])("is undefined for output without a version: %j", (stdout) => {
    expect(parseVersion(0, stdout)).toBeUndefined();
  });

  it("only looks at the first 200 characters", () => {
    expect(VERSION_SCAN_CHARS).toBe(200);
    expect(parseVersion(0, `${"x".repeat(200)}1.2.3`)).toBeUndefined();
    expect(parseVersion(0, `${"x".repeat(193)}1.2.3`)).toBe("1.2.3");
    // A version cut by the limit is read as far as the limit, nothing past it.
    expect(parseVersion(0, `${"x".repeat(190)}1.2.3-beta.12345`)).toBe("1.2.3-beta");
  });

  it("returns only the match, never the rest of the output", () => {
    const secret = "SECRET /Users/someone/work prompt text";
    const version = parseVersion(0, `claude 2.0.1 ${secret}`);
    expect(version).toBe("2.0.1");
    expect(version).not.toContain("SECRET");
  });
});
