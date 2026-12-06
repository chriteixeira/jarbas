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

  it("refuses `add --session-id` without its provider's shape with one fixed line, and stores nothing", async () => {
    for (const [provider, id] of [["claude-code", "a b;$(echo secret)"], ["codex", "../secret"], ["opencode", "ses_secret`x`"], ["opencode", "0f6c1d3e-8a2b-4c5d-9e7f-1a2b3c4d5e6f"]]) {
      const message = await messageOf(["add", "--provider", provider ?? "", "--session-id", id ?? "", "--project", ".", "--title", "t"]);
      expect(message).toBe("--session-id: not a valid session ID for this provider");
    }
    await expect(harness.readJson(harness.catalogFile)).rejects.toThrow();
  });

  it.each([
    ["add", ["add", "--provider", "codex", "--session-id", "019a1b2c-3d4e-7f00-8a00-0123456789ab", "--project", "missing-sentinel-folder", "--title", "t"]],
    ["list", ["list", "--project", "missing-sentinel-folder", "--no-sync"]],
  ])("refuses `%s --project` that does not exist with a fixed text, never the typed path", async (_name, args) => {
    const message = await messageOf(args);
    expect(message).toBe("--project must be an existing directory");
    expect(`${message}${harness.stdout}${harness.stderr}`).not.toContain("sentinel");
  });

  it("leaves the other errors as they were", async () => {
    await expect(harness.run(["rename", "00000000-0000-4000-8000-0000000000ff", "t"])).rejects.toThrow("Catalog entry not found: 00000000-0000-4000-8000-0000000000ff");
  });
});
