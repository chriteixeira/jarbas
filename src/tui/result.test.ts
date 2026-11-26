import { describe, expect, it } from "vitest";
import { isTuiResult } from "./result.js";

const launch = { command: { command: "/opt/mirante-test/bin/claude", args: ["--resume", "abc"], cwd: "/work/app" }, program: "claude" };

describe("isTuiResult", () => {
  it("accepts a result that carries a launch request", () => {
    expect(isTuiResult({ launch })).toBe(true);
  });

  it.each([undefined, null, "claude", 0, {}, { launch: {} }, { launch: { ...launch, program: 3 } }, { command: launch.command }])("refuses %j", (value) => {
    expect(isTuiResult(value)).toBe(false);
  });
});
