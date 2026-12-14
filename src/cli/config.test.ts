import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliHarness, NOW } from "../../test/cli-harness.js";

describe("jarbas config", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  const show = async (...global: string[]): Promise<{ version: number; discovery: Record<string, unknown>; setup: { saved: boolean; clis: string[]; features: string[]; savedAt?: string } }> =>
    JSON.parse(await harness.run([...global, "config", "show"]));

  it("shows the defaults without creating the config file or the data directory", async () => {
    expect(await show()).toEqual({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: false, clis: [], features: [] } });
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
  });

  it("sets the sync mode, and rejects an unknown mode", async () => {
    expect(await harness.run(["config", "sync-mode", "manual"])).toBe("syncMode: manual\n");
    expect((await show()).discovery.syncMode).toBe("manual");
    await expect(harness.run(["config", "sync-mode", "sometimes"])).rejects.toThrow();
    expect((await show()).discovery.syncMode).toBe("manual");
  });

  it("sets the update check without saving a setup, writes nothing for a repeat, and rejects another state", async () => {
    expect(await harness.run(["config", "update-check", "off"])).toBe("checkUpdates: off\n");
    expect(await show()).toMatchObject({ checkUpdates: false, setup: { saved: false } });
    const before = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "update-check", "off"]);
    expect(await fs.readFile(harness.configFile, "utf8")).toBe(before);
    expect(await harness.run(["config", "update-check", "on"])).toBe("checkUpdates: on\n");
    expect(await show()).toMatchObject({ checkUpdates: true });
    await expect(harness.run(["config", "update-check", "sometimes"])).rejects.toThrow();
    expect(await show()).toMatchObject({ checkUpdates: true });
  });

  const setup = async (): Promise<unknown> => (await show()).setup;
  const ALL_OFFERED = ["sync", "mcp", "skills", "running", "limits", "syncOnStart", "checkUpdates"];

  it("checks and unchecks CLIs one at a time, with the time of the save, and keeps the others", async () => {
    expect(await harness.run(["config", "cli", "codex", "on"])).toBe("codex: on\n");
    expect(await setup()).toEqual({ saved: true, clis: ["codex"], features: [], savedAt: NOW });
    await harness.run(["config", "cli", "claude-code", "on"]);
    expect((await setup() as { clis: string[] }).clis).toEqual(["codex", "claude-code"]);
    expect(await harness.run(["config", "cli", "codex", "off"])).toBe("codex: off\n");
    expect((await setup() as { clis: string[] }).clis).toEqual(["claude-code"]);
  });

  it("checks and unchecks the features sync, mcp, and skills, and rejects another name", async () => {
    expect(await harness.run(["config", "feature", "mcp", "on"])).toBe("mcp: on\n");
    await harness.run(["config", "feature", "sync", "on"]);
    expect(await setup()).toEqual({ saved: true, clis: [], features: ["mcp", "sync"], savedAt: NOW });
    await harness.run(["config", "feature", "mcp", "off"]);
    expect((await setup() as { features: string[] }).features).toEqual(["sync"]);
    expect(await harness.run(["config", "feature", "skills", "on"])).toBe("skills: on\n");
    expect((await setup() as { features: string[] }).features).toEqual(["sync", "skills"]);
    await expect(harness.run(["config", "feature", "plugins", "on"])).rejects.toThrow("skills");
  });

  it("saves a fresh setup with only what the first command names, and counts an off as a save", async () => {
    await harness.run(["config", "cli", "opencode", "off"]);
    expect(await setup()).toEqual({ saved: true, clis: [], features: [], savedAt: NOW });
  });

  it("rejects an unknown CLI, a state that is not on or off, and a purge with on, without writing", async () => {
    await expect(harness.run(["config", "cli", "gemini", "on"])).rejects.toThrow("claude-code, codex");
    await expect(harness.run(["config", "cli", "codex", "maybe"])).rejects.toThrow();
    await expect(harness.run(["config", "cli", "codex", "on", "--purge"])).rejects.toThrow("--purge only works with off");
    expect(await harness.exists(harness.configFile)).toBe(false);
  });

  it("reads an old format file as not set up, leaves it alone, and replaces it at the first save", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    const old = JSON.stringify({ version: 2, discovery: { syncMode: "manual", include: [], exclude: [], providers: { codex: { consent: "granted", consentAt: NOW } } } });
    await fs.writeFile(harness.configFile, old);
    expect(await setup()).toEqual({ saved: false, clis: [], features: [] });
    expect(await fs.readFile(harness.configFile, "utf8")).toBe(old);
    await harness.run(["config", "cli", "claude-code", "on"]);
    expect(await harness.readJson(harness.configFile)).toEqual({
      version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: [], offered: ALL_OFFERED, savedAt: NOW },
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

  it("does not write when an add repeats, a remove finds nothing, or a setup answer is already saved", async () => {
    await harness.run(["config", "exclude", "add", "/x"]);
    const before = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "exclude", "add", "/x"]);
    await harness.run(["config", "exclude", "remove", "/never-added"]);
    await harness.run(["config", "sync-mode", "auto"]);
    await harness.run(["config", "cli", "codex", "on"]);
    const checked = await fs.readFile(harness.configFile, "utf8");
    await harness.run(["config", "cli", "codex", "on"]);
    await harness.run(["config", "cli", "claude-code", "off"]);
    await harness.run(["config", "feature", "mcp", "off"]);
    expect(await fs.readFile(harness.configFile, "utf8")).toBe(checked);
    expect(JSON.parse(before).discovery.exclude).toEqual(["/x"]);
  });

  it.each([
    [["sync-mode", "sometimes"], "<mode>: must be one of auto, manual"],
    [["update-check", "sometimes"], "<state>: must be one of on, off"],
    [["include", "sometimes", "/x"], "<action>: must be one of add, remove"],
    [["exclude", "sometimes", "/x"], "<action>: must be one of add, remove"],
    [["cli", "sometimes", "on"], "<name>: must be one of claude-code, codex, opencode"],
    [["cli", "codex", "sometimes"], "<state>: must be one of on, off"],
    [["feature", "sometimes", "on"], "<name>: must be one of sync, mcp, skills, running, limits"],
    [["feature", "mcp", "sometimes"], "<state>: must be one of on, off"],
  ])("refuses config %j with one line that names the allowed values and never the typed one, without writing", async (args, message) => {
    const error = await harness.run(["config", ...args]).then(() => undefined, (caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(message);
    expect(harness.stderr + harness.stdout).not.toContain("sometimes");
    expect(await harness.exists(harness.configFile)).toBe(false);
  });

  it("still lists the allowed values of every choice argument for the help", () => {
    const config = harness.program().commands.find((command) => command.name() === "config");
    const choices = Object.fromEntries((config?.commands ?? []).map((command) => [command.name(), command.registeredArguments.map((argument) => argument.argChoices ?? null)]));
    expect(choices).toEqual({
      show: [], "sync-mode": [["auto", "manual"]], "update-check": [["on", "off"]], include: [["add", "remove"], null], exclude: [["add", "remove"], null],
      cli: [["claude-code", "codex", "opencode"], ["on", "off"]], feature: [["sync", "mcp", "skills", "running", "limits"], ["on", "off"]],
    });
    expect(config?.commands.find((command) => command.name() === "include")?.helpInformation()).toContain('action      (choices: "add", "remove")');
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
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
  });

  it("shows only what this version knows from a newer config, keeps the rest on disk, and refuses an unknown name typed on the command line", async () => {
    const known = { version: 4, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["codex"], features: ["sync"], offered: ALL_OFFERED, savedAt: NOW } };
    const newer = { ...known, theme: "dark", setup: { ...known.setup, clis: ["codex", "gemini"], features: ["sync", "voice"], offered: [...ALL_OFFERED, "voice"] } };
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, JSON.stringify(newer));
    const shown = await harness.run(["config", "show"]);
    expect(JSON.parse(shown)).toEqual({ ...known, setup: { saved: true, clis: ["codex"], features: ["sync"], savedAt: NOW }, checkUpdates: false });
    for (const unknown of ["theme", "gemini", "voice", "offered"]) expect(shown).not.toContain(unknown);
    await expect(harness.run(["config", "feature", "voice", "on"])).rejects.toThrow("skills");
    await expect(harness.run(["config", "cli", "gemini", "on"])).rejects.toThrow("opencode");
    await harness.run(["config", "feature", "mcp", "on"]);
    expect(await harness.readJson(harness.configFile)).toEqual({ ...newer, setup: { ...newer.setup, features: ["sync", "mcp", "voice"] } });
  });

  describe("a config saved by 0.0.1 (no offered list, no update answer)", () => {
    const OLD = { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: "2026-11-01T12:00:00.000Z" } };
    beforeEach(async () => {
      await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
      await fs.writeFile(harness.configFile, JSON.stringify(OLD));
    });

    it("shows the options added since as checked and the others as stored, without writing", async () => {
      expect(await show()).toEqual({ ...OLD, setup: { ...OLD.setup, features: ["sync", "running", "limits"] }, checkUpdates: true });
      expect(await harness.readJson(harness.configFile)).toEqual(OLD);
    });

    it("keeps Show running sessions off after `config feature running off`, and the update check off after `config update-check off`", async () => {
      await harness.run(["config", "feature", "running", "off"]);
      expect((await show()).setup.features).toEqual(["sync", "limits"]);
      expect(await harness.run(["config", "update-check", "off"])).toBe("checkUpdates: off\n");
      expect(await show()).toMatchObject({ checkUpdates: false });
      expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: false, setup: { features: ["sync"], offered: ["sync", "mcp", "skills", "syncOnStart", "running"] } });
    });

    it("keeps Show usage limits on for an older setup until `config feature limits off` turns it off, and on again with `on`", async () => {
      expect(await harness.run(["config", "feature", "limits", "off"])).toBe("limits: off\n");
      expect((await show()).setup.features).toEqual(["sync", "running"]);
      expect(await harness.readJson(harness.configFile)).toMatchObject({ setup: { features: ["sync"], offered: ["sync", "mcp", "skills", "syncOnStart", "limits"] } });
      expect(await harness.run(["config", "feature", "limits", "on"])).toBe("limits: on\n");
      expect((await show()).setup.features).toEqual(["sync", "limits", "running"]);
    });
  });

  it("refuses to read an invalid config and leaves it unchanged", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, "{\"version\":9}");
    await expect(harness.run(["config", "show"])).rejects.toThrow("invalid or unsupported config");
    await expect(harness.run(["config", "sync-mode", "manual"])).rejects.toThrow("file left unchanged");
    expect(await fs.readFile(harness.configFile, "utf8")).toBe("{\"version\":9}");
  });
});
