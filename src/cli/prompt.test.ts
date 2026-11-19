import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { askLine } from "./prompt.js";

describe("askLine", () => {
  it("writes the question and resolves with the first line", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const answer = askLine("Proceed? ", input, output);
    input.write("yes\nignored\n");
    expect(await answer).toBe("yes");
    expect(output.read()?.toString()).toBe("Proceed? ");
  });

  it("resolves with an empty answer when the input ends without a line", async () => {
    const input = new PassThrough();
    const answer = askLine("Proceed? ", input, new PassThrough());
    input.end();
    expect(await answer).toBe("");
  });
});
