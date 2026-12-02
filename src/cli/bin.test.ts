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

  it("lists nothing from a provider while the setup was never saved, prints a hint on stderr, and touches no home or Claude directory", async () => {
    await bin.writeCatalog(2);
    const result = await bin.run(["list", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveLength(2);
    expect(result.stderr).toContain("Run `mirante` to set it up");
    expect(await fs.readdir(bin.home)).toEqual([]);
    expect(await fs.readdir(bin.claude)).toEqual([]);
    expect(await bin.decoyStarted()).toBe(false);
  }, 30_000);

  it("still reports an unknown command as unknown", async () => {
    const result = await bin.run(["bogus"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("unknown command 'bogus'");
  }, 30_000);

  it("says one fixed line and fails for `mirante sync` while the setup was never saved, and starts and reads nothing", async () => {
    const result = await bin.run(["sync", "--json"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Mirante is not set up. Run `mirante` in a terminal");
    expect(await fs.readdir(bin.home)).toEqual([]);
    expect(await fs.readdir(bin.claude)).toEqual([]);
    expect(await bin.decoyStarted()).toBe(false);
  }, 30_000);

  /**
   * The one test that lets the real Claude Agent SDK run (the real `listSessions`, in the subprocess, where `test/setup.ts` has no mock), with the
   * owner's approval. It cannot see the real home or the real `~/.claude`: the harness gives the subprocess `HOME` (the home directory, which
   * Mirante's default data directory comes from, and which the SDK falls back to) and `CLAUDE_CONFIG_DIR` (where the SDK reads `projects/`), both
   * inside the temporary folder, and `--catalog` and `--config` for Mirante's own files. The SDK reads files only (read in `node_modules`: `listSessions`
   * lists `<CLAUDE_CONFIG_DIR>/projects/*` with readdir, stat, open, and read, and starts no process and makes no network call), and the folder is empty.
   */
  it("detects codex and opencode on PATH without starting them, and never starts one that is not checked, with the real SDK listing an empty config folder", async () => {
    expect(await fs.readdir(bin.claude)).toEqual([]);
    expect((await bin.run(["config", "cli", "claude-code", "on"])).code).toBe(0);
    expect((await bin.run(["config", "feature", "sync", "on"])).code).toBe(0);
    const result = await bin.run(["sync", "--json"]);
    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout) as { providers: { provider: string; cli: string; status: string; sessions?: number }[] };
    expect(report.providers.find((item) => item.provider === "claude-code")).toMatchObject({ status: "synced", sessions: 0 });
    expect(report.providers.find((item) => item.provider === "codex")).toEqual({ provider: "codex", cli: "found", status: "off" });
    expect(report.providers.find((item) => item.provider === "opencode")).toEqual({ provider: "opencode", cli: "found", status: "off" });
    expect(await bin.decoyStarted()).toBe(false);
    expect(await fs.readdir(bin.home)).toEqual([]); // Nothing was written to the temporary home, and Mirante's files went to --catalog and --config.
    expect(await fs.readdir(bin.claude)).toEqual([]);
  }, 60_000);
});
