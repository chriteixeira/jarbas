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
    expect(await show()).toEqual({ version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } });
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("sets the sync mode, and rejects an unknown mode", async () => {
    expect(await harness.run(["config", "sync-mode", "manual"])).toBe("syncMode: manual\n");
    expect((await show()).discovery.syncMode).toBe("manual");
    await expect(harness.run(["config", "sync-mode", "sometimes"])).rejects.toThrow();
    expect((await show()).discovery.syncMode).toBe("manual");
  });

  const providers = async (): Promise<unknown> => (await show()).discovery.providers;

  it("grants and revokes consent for every provider with a timestamp when no provider is named", async () => {
    expect(await harness.run(["config", "consent", "grant"])).toBe("claude-code consent: granted\ncodex consent: granted\nopencode consent: granted\n");
    expect(await providers()).toEqual({ "claude-code": { consent: "granted", consentAt: NOW }, codex: { consent: "granted", consentAt: NOW }, opencode: { consent: "granted", consentAt: NOW } });
    expect(await harness.run(["config", "consent", "revoke"])).toBe("claude-code consent: declined\ncodex consent: declined\nopencode consent: declined\n");
    expect(await providers()).toEqual({ "claude-code": { consent: "declined", consentAt: NOW }, codex: { consent: "declined", consentAt: NOW }, opencode: { consent: "declined", consentAt: NOW } });
    await expect(harness.run(["config", "consent", "maybe"])).rejects.toThrow();
  });

  it("changes only the named provider", async () => {
    expect(await harness.run(["config", "consent", "grant", "codex"])).toBe("codex consent: granted\n");
    expect(await providers()).toEqual({ codex: { consent: "granted", consentAt: NOW } });
    await harness.run(["config", "consent", "revoke", "claude-code"]);
    expect(await providers()).toEqual({ codex: { consent: "granted", consentAt: NOW }, "claude-code": { consent: "declined", consentAt: NOW } });
  });

  it("rejects an unknown provider without writing", async () => {
    await expect(harness.run(["config", "consent", "grant", "gemini"])).rejects.toThrow("claude-code, codex");
    expect(await harness.exists(harness.configFile)).toBe(false);
  });

  it("grants and revokes the one overall inventory consent, with a time, and leaves the provider answers alone", async () => {
    await harness.run(["config", "consent", "grant", "codex"]);
    expect(await harness.run(["config", "inventory-consent", "grant"])).toBe("inventory consent: granted\n");
    expect((await show() as { inventory?: unknown }).inventory).toEqual({ consent: "granted", consentAt: NOW });
    expect(await harness.run(["config", "inventory-consent", "revoke"])).toBe("inventory consent: declined\n");
    expect((await show() as { inventory?: unknown }).inventory).toEqual({ consent: "declined", consentAt: NOW });
    expect(await providers()).toEqual({ codex: { consent: "granted", consentAt: NOW } });
    await expect(harness.run(["config", "inventory-consent", "maybe"])).rejects.toThrow();
  });

  it("writes nothing for an inventory answer that is already stored, and none of the provider consent commands touch it", async () => {
    await harness.run(["config", "inventory-consent", "grant"]);
    const before = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "inventory-consent", "grant"]);
    await harness.run(["config", "consent", "revoke"]);
    expect(JSON.parse(await fs.readFile(harness.configFile, "utf8"))).toMatchObject({ inventory: JSON.parse(before).inventory });
  });

  it("migrates a version 1 consent to the claude-code entry and writes version 2", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, JSON.stringify({ version: 1, discovery: { consent: "granted", consentAt: NOW, syncMode: "auto", include: [], exclude: [] } }));
    expect(await providers()).toEqual({ "claude-code": { consent: "granted", consentAt: NOW } });
    await harness.run(["config", "consent", "grant", "codex"]);
    expect(await harness.readJson(harness.configFile)).toEqual({
      version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: { "claude-code": { consent: "granted", consentAt: NOW }, codex: { consent: "granted", consentAt: NOW } } },
    });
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
    await harness.run(["config", "consent", "grant", "codex"]);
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
