import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";
import { fakeId } from "../../test/native-ids.js";

describe("the default data directory mode", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  const modeOf = async (target: string): Promise<number> => (await fs.stat(target)).mode & 0o777;
  const dataDirectory = (): string => path.join(harness.home, ".jarbas");

  async function existingDirectory(mode: number, directory = dataDirectory()): Promise<void> {
    await fs.mkdir(directory, { recursive: true });
    await fs.chmod(directory, mode);
  }

  it("tightens an existing ~/.jarbas to 0700 on a config write", async () => {
    await existingDirectory(0o755);
    await harness.run(["config", "sync-mode", "manual"]);
    expect(await modeOf(dataDirectory())).toBe(0o700);
    expect(await modeOf(harness.configFile)).toBe(0o600);
  });

  it("tightens it on a catalog write", async () => {
    await existingDirectory(0o750);
    await harness.run(["add", "--provider", "codex", "--session-id", fakeId("s", "codex"), "--project", ".", "--title", "t"]);
    expect(await modeOf(dataDirectory())).toBe(0o700);
  });

  it("does not change it for a read, and not when a write has nothing to change", async () => {
    await existingDirectory(0o755);
    await harness.run(["config", "show"]);
    await harness.run(["list", "--no-sync"]);
    await harness.run(["config", "sync-mode", "auto"]);
    expect(await modeOf(dataDirectory())).toBe(0o755);
  });

  it("never changes the directory of a custom --config or --catalog path, even the default one when the custom path lies in it", async () => {
    const custom = path.join(harness.project, "custom-dir");
    await existingDirectory(0o755, custom);
    await harness.run(["--config", path.join(custom, "config.json"), "config", "sync-mode", "manual"]);
    await harness.run(["--catalog", path.join(custom, "catalog.json"), "add", "--provider", "codex", "--session-id", fakeId("s", "codex"), "--project", ".", "--title", "t"]);
    expect(await modeOf(custom)).toBe(0o755);
    await existingDirectory(0o755);
    await harness.run(["--config", path.join(dataDirectory(), "other-config.json"), "config", "sync-mode", "manual"]);
    expect(await modeOf(dataDirectory())).toBe(0o755);
  });

  it("creates a missing ~/.jarbas with 0700", async () => {
    await harness.run(["config", "sync-mode", "manual"]);
    expect(await modeOf(dataDirectory())).toBe(0o700);
  });
});
