import { describe, expect, it } from "vitest";
import { isOpencodeId } from "./id.js";

describe("isOpencodeId", () => {
  it("takes an ID of `ses_` and letters and digits (`isNativeId`)", () => {
    expect(isOpencodeId("ses_abc123")).toBe(true);
  });

  it.each([["another prefix", "abc123"], ["an option", "-ses_abc"], ["surrounding space", " ses_abc"], ["a control character", "ses_a\u0007"], ["a space", "ses_a b"], ["a slash", "ses_a/b"], ["the bare prefix", "ses_"], ["empty", ""], ["not a string", 42], ["absent", undefined]])("refuses %s", (_name, id) => {
    expect(isOpencodeId(id)).toBe(false);
  });
});
