import { describe, expect, it } from "vitest";
import { isOpencodeId } from "./id.js";

describe("isOpencodeId", () => {
  it("takes an ID that passes the catalog rules and starts with ses_", () => {
    expect(isOpencodeId("ses_abc123")).toBe(true);
  });

  it.each([["another prefix", "abc123"], ["an option", "-ses_abc"], ["surrounding space", " ses_abc"], ["a control character", "ses_a\u0007"], ["empty", ""], ["not a string", 42], ["absent", undefined]])("refuses %s", (_name, id) => {
    expect(isOpencodeId(id)).toBe(false);
  });
});
