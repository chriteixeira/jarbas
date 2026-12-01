import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BinHarness } from "../../test/bin-harness.js";

/** Runs the real entry point as a subprocess (bare mirante and the tui options). */
describe("bin/mirante entry point, bare mirante and the tui options", () => {
  const bin = new BinHarness();
  beforeEach(() => bin.setup());
  afterEach(() => bin.teardown());

  it("prints help and exits 0 for bare mirante (with only global options) when not on a terminal", async () => {
    const result = await bin.run([]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Usage: mirante");
    expect(result.stdout).toContain("tui");
    expect(await fs.readdir(bin.home)).toEqual([]);
  }, 30_000);

  it("prints help for bare mirante with only the tui options when not on a terminal", async () => {
    for (const args of [["--global"], ["--path", "."]]) {
      const result = await bin.run(args);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain("Usage: mirante");
      expect(await fs.readdir(bin.home)).toEqual([]);
    }
  }, 30_000);

  it("reports a --path without a value as a missing argument, also when not on a terminal", async () => {
    const result = await bin.run(["--path"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("error: option '--path <folder>' argument missing\n");
    expect(await fs.readdir(bin.home)).toEqual([]);
  }, 30_000);

  it("refuses --global together with --path, before the terminal check, with a fixed one-line error", async () => {
    const result = await bin.run(["tui", "--global", "--path", "/some/where"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("ERROR: --global and --path cannot be used together\n");
    expect(await fs.readdir(bin.home)).toEqual([]);
  }, 30_000);

  it("refuses mirante tui when not on a terminal, before syncing or starting anything", async () => {
    const result = await bin.run(["tui"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("ERROR: mirante tui needs an interactive terminal\n");
    expect(result.stdout).toBe("");
    expect(await fs.readdir(bin.home)).toEqual([]);
    expect(await bin.decoyStarted()).toBe(false);
  }, 30_000);
});
