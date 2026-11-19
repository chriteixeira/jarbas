import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness, NOW } from "../../test/cli-harness.js";

describe("mirante config", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  const show = async (...global: string[]): Promise<{ version: number; discovery: Record<string, unknown> }> =>
    JSON.parse(await harness.run([...global, "config", "show"]));

  it("shows the defaults without creating the config file or the data directory", async () => {
    expect(await show()).toEqual({ version: 1, discovery: { syncMode: "auto", include: [], exclude: [] } });
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("sets the sync mode, and rejects an unknown mode", async () => {
    expect(await harness.run(["config", "sync-mode", "manual"])).toBe("syncMode: manual\n");
    expect((await show()).discovery.syncMode).toBe("manual");
    await expect(harness.run(["config", "sync-mode", "sometimes"])).rejects.toThrow();
    expect((await show()).discovery.syncMode).toBe("manual");
  });

  it("grants and revokes consent with a timestamp", async () => {
    expect(await harness.run(["config", "consent", "grant"])).toBe("consent: granted\n");
    expect((await show()).discovery).toMatchObject({ consent: "granted", consentAt: NOW });
    expect(await harness.run(["config", "consent", "revoke"])).toBe("consent: declined\n");
    expect((await show()).discovery).toMatchObject({ consent: "declined", consentAt: NOW });
    await expect(harness.run(["config", "consent", "maybe"])).rejects.toThrow();
  });

  it.each(["include", "exclude"])("adds, de-duplicates, and removes a %s path, stored absolute", async (list) => {
    await fs.mkdir(path.join(harness.project, "repo", "app"), { recursive: true });
    await harness.run(["config", list, "add", "repo/app"]);
    await harness.run(["config", list, "add", path.join(harness.project, "repo", "app")]);
    await harness.run(["config", list, "add", "/not/here/yet"]);
    expect((await show()).discovery[list]).toEqual([path.join(harness.project, "repo", "app"), "/not/here/yet"]);
    await harness.run(["config", list, "remove", "repo/app"]);
    expect((await show()).discovery[list]).toEqual(["/not/here/yet"]);
    await harness.run(["config", list, "remove", "/not/here/yet"]);
    expect((await show()).discovery[list]).toEqual([]);
  });

  it("stores the real path of a symlinked directory and removes it by either spelling", async () => {
    await fs.mkdir(path.join(harness.project, "real"));
    await fs.symlink(path.join(harness.project, "real"), path.join(harness.project, "alias"));
    await harness.run(["config", "include", "add", "alias"]);
    expect((await show()).discovery.include).toEqual([path.join(harness.project, "real")]);
    await harness.run(["config", "include", "remove", "alias"]);
    expect((await show()).discovery.include).toEqual([]);
  });

  it("does not write when an add repeats or a remove finds nothing", async () => {
    await harness.run(["config", "exclude", "add", "/x"]);
    const before = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "exclude", "add", "/x"]);
    await harness.run(["config", "exclude", "remove", "/never-added"]);
    await harness.run(["config", "sync-mode", "auto"]);
    await harness.run(["config", "consent", "grant"]);
    const granted = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "consent", "grant"]);
    expect(await fs.readFile(harness.configFile, "utf8")).toBe(granted);
    expect(JSON.parse(before).discovery.exclude).toEqual(["/x"]);
  });

  it("rejects unsafe paths and unknown actions without writing", async () => {
    await expect(harness.run(["config", "include", "add", "bad\u001bpath"])).rejects.toThrow();
    await expect(harness.run(["config", "include", "toggle", "/x"])).rejects.toThrow();
    expect(await harness.exists(harness.configFile)).toBe(false);
  });

  it("writes the config privately and atomically", async () => {
    await harness.run(["config", "sync-mode", "manual"]);
    expect((await fs.stat(harness.configFile)).mode & 0o777).toBe(0o600);
    expect((await fs.stat(path.dirname(harness.configFile))).mode & 0o777).toBe(0o700);
    expect(await fs.readdir(path.dirname(harness.configFile))).toEqual(["config.json"]);
  });

  it("uses --config, before or after the command, and leaves the default home alone", async () => {
    await harness.run(["--config", "custom/config.json", "config", "sync-mode", "manual"]);
    await harness.run(["config", "exclude", "add", "/x", "--config", "custom/config.json"]);
    expect(await harness.readJson(path.join(harness.project, "custom", "config.json"))).toMatchObject({ discovery: { syncMode: "manual", exclude: ["/x"] } });
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("refuses to read an invalid config and leaves it unchanged", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, "{\"version\":9}");
    await expect(harness.run(["config", "show"])).rejects.toThrow("invalid or unsupported config");
    await expect(harness.run(["config", "sync-mode", "manual"])).rejects.toThrow("file left unchanged");
    expect(await fs.readFile(harness.configFile, "utf8")).toBe("{\"version\":9}");
  });
});
