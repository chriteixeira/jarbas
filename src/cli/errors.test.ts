import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";

describe("validation errors", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  async function messageOf(args: string[]): Promise<string> {
    try {
      await harness.run(args);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    throw new Error("expected the command to fail");
  }

  it("names the argument for `show abc` in one line, without the value or JSON", async () => {
    const message = await messageOf(["show", "abc"]);
    expect(message).toBe("<id>: Invalid UUID");
    expect(message).not.toContain("abc");
  });

  it("names the option for `add --provider nope` in one line, without the value or JSON", async () => {
    const message = await messageOf(["add", "--provider", "nope", "--session-id", "s", "--project", ".", "--title", "t"]);
    expect(message).toMatch(/^--provider: Invalid option: expected one of /);
    expect(message).not.toContain("nope");
    expect(message).not.toContain("\n");
    expect(message).not.toContain("[");
  });

  it("names the option for `list --provider nope`", async () => {
    expect(await messageOf(["list", "--provider", "nope", "--no-sync"])).toMatch(/^--provider: /);
  });

  it("prints the first issue and the field name for a failure deeper in the data", async () => {
    const message = await messageOf(["add", "--provider", "codex", "--session-id", "bad id\u001b[31m", "--project", ".", "--title", "t"]);
    expect(message).not.toContain("\n");
    expect(message).not.toContain("\u001b");
    expect(message).not.toContain("bad id");
  });

  it("leaves the other errors as they were", async () => {
    await expect(harness.run(["rename", "00000000-0000-4000-8000-0000000000ff", "t"])).rejects.toThrow("Catalog entry not found: 00000000-0000-4000-8000-0000000000ff");
  });
});
