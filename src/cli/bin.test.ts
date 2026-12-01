import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BinHarness } from "../../test/bin-harness.js";

const ENTRY_COUNT = 3000;

/** Runs the real entry point as a subprocess (output, errors, and discovery). */
describe("bin/mirante entry point, output, errors, and discovery", () => {
  const bin = new BinHarness();
  beforeEach(() => bin.setup());
  afterEach(() => bin.teardown());

  it("does not truncate large piped --json output, even when the reader is slow, and exits 0", async () => {
    await bin.writeCatalog(ENTRY_COUNT);
    const result = await bin.run(["list", "--json", "--no-sync"], true);
    expect(result.code).toBe(0);
    expect(result.stdout.length).toBeGreaterThan(1_000_000);
    expect(JSON.parse(result.stdout)).toHaveLength(ENTRY_COUNT);
  }, 30_000);

  it("exits with a non-zero code and the error on stderr when a command fails", async () => {
    const result = await bin.run(["show", "00000000-0000-4000-8000-000000000001"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("ERROR:");
    expect(result.stdout).toBe("");
  }, 30_000);

  it("lists nothing from a provider without consent, prints a hint on stderr, and touches no home or Claude directory", async () => {
    await bin.writeCatalog(2);
    const result = await bin.run(["list", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveLength(2);
    expect(result.stderr).toContain("mirante sync");
    expect(await fs.readdir(bin.home)).toEqual([]);
    expect(await fs.readdir(bin.claude)).toEqual([]);
    expect(await bin.decoyStarted()).toBe(false);
  }, 30_000);

  it("still reports an unknown command as unknown", async () => {
    const result = await bin.run(["bogus"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("unknown command 'bogus'");
  }, 30_000);

  it("detects codex and opencode on PATH without starting them, and asks nothing and reads nothing without consent", async () => {
    const result = await bin.run(["sync", "--json"]);
    expect(result.code).toBe(1);
    const report = JSON.parse(result.stdout) as { providers: { provider: string; cli: string; status: string }[] };
    expect(report.providers.find((item) => item.provider === "codex")).toEqual({ provider: "codex", cli: "found", status: "no-consent" });
    expect(report.providers.find((item) => item.provider === "opencode")).toEqual({ provider: "opencode", cli: "found", status: "no-consent" });
    expect(report.providers.find((item) => item.provider === "claude-code")?.status).toBe("no-consent");
    expect(result.stderr).toContain("not a terminal");
    expect(await fs.readdir(bin.home)).toEqual([]);
    expect(await fs.readdir(bin.claude)).toEqual([]);
    expect(await bin.decoyStarted()).toBe(false);
  }, 30_000);
});
