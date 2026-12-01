import { describe, expect, it } from "vitest";
import { errorCode, isMissing } from "./errors.js";

describe("system error codes", () => {
  it("reads the code of an Error and of a plain object, and nothing else", () => {
    expect(errorCode(Object.assign(new Error("x"), { code: "EEXIST" }))).toBe("EEXIST");
    expect(errorCode({ code: "ESRCH" })).toBe("ESRCH");
    for (const value of [new Error("x"), { code: 2 }, null, undefined, "ENOENT"]) expect(errorCode(value)).toBeUndefined();
  });

  it("calls only ENOENT missing", () => {
    expect(isMissing(Object.assign(new Error("x"), { code: "ENOENT" }))).toBe(true);
    expect(isMissing({ code: "ENOENT" })).toBe(true);
    for (const value of [Object.assign(new Error("x"), { code: "EACCES" }), new Error("ENOENT"), undefined]) expect(isMissing(value)).toBe(false);
  });
});
