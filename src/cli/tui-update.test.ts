import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, NOW, fakeLister } from "../../test/cli-harness.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";
import type { FetchLatest } from "../update/registry-fetch.js";

const harness = new CliHarness();
beforeEach(async () => { await harness.setup(); });
afterEach(() => harness.teardown());

/** A fake registry that answers with `version`, counting its calls. */
const registry = (version = "999.0.0") => vi.fn<FetchLatest>(async () => JSON.stringify({ name: "jarbas", version }));

async function openTui(deps: Parameters<CliHarness["program"]>[0] = {}, ...args: string[]): Promise<TuiProps> {
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  await harness.program({ runTui, isTerminal: () => true, listers: [], ...deps }).parseAsync(["node", "jarbas", ...args, "tui"]);
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return props;
}

const check = async (props: TuiProps) => props.updates?.(new AbortController().signal);
const updateFile = (): string => path.join(harness.home, ".jarbas", "update.json");

describe("jarbas tui: Check for updates", () => {
  it("shows the box checked on a first start, unchecked for a setup a script saved without it, and as stored after that", async () => {
    expect((await openTui()).checkUpdates).toBe(true);
    await harness.enable(["claude-code"]);
    expect((await openTui()).checkUpdates).toBe(false); // The first `jarbas config` command saves only what it names: off, and Home is not replaced by Setup.
    expect((await openTui()).setup).toEqual({ clis: ["claude-code"], features: ["sync"] });
    await harness.run(["config", "update-check", "on"]);
    expect((await openTui()).checkUpdates).toBe(true);
  });

  it("checks it for a config saved by 0.0.1, which was never offered it, and asks the registry; an explicit no stays off", async () => {
    const OLD = { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW } };
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, JSON.stringify(OLD));
    const fetchLatest = registry();
    const props = await openTui({ fetchLatest });
    expect(props.checkUpdates).toBe(true);
    expect(await check(props)).toEqual({ version: "999.0.0", command: undefined });
    expect(fetchLatest).toHaveBeenCalledOnce();
    expect(await harness.readJson(harness.configFile)).toEqual(OLD); // Reading made nothing explicit.
    await fs.writeFile(harness.configFile, JSON.stringify({ ...OLD, checkUpdates: false })); // A build before the offered list, unchecked.
    await fs.rm(updateFile());
    const unchecked = await openTui({ fetchLatest });
    expect(unchecked.checkUpdates).toBe(false);
    expect(await check(unchecked)).toBeUndefined();
    expect(fetchLatest).toHaveBeenCalledOnce();
  });

  it("writes the box after a turn-on on a 0.0.1 config as it counted (checked), so recording it as offered does not turn it off", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, JSON.stringify({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW } }));
    await (await openTui()).saveSetup({ clis: ["claude-code"], features: ["sync", "running", "mcp"] });
    expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: true, setup: { features: ["sync", "running", "mcp"] } });
  });

  it("writes the box with the Setup screen's save, and leaves it alone on a save without it (a turn-on)", async () => {
    const props = await openTui();
    await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true, true);
    expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: true, setup: { saved: true, savedAt: NOW } });
    await props.saveSetup({ clis: ["claude-code"], features: [] });
    expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: true, setup: { features: [] } });
    await props.saveSetup({ clis: ["claude-code"], features: [] }, true, false);
    expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: false });
  });

  it("asks the registry once, keeps the version and the time next to the config, and uses that for an hour without asking again", async () => {
    await harness.enable(["claude-code"]);
    await harness.run(["config", "update-check", "on"]);
    const fetchLatest = registry();
    expect(await check(await openTui({ fetchLatest }))).toEqual({ version: "999.0.0", command: undefined }); // A source clone: no update command.
    expect(await harness.readJson(updateFile())).toEqual({ checkedAt: NOW, version: "999.0.0" });
    expect(await check(await openTui({ fetchLatest }))).toEqual({ version: "999.0.0", command: undefined });
    expect(fetchLatest).toHaveBeenCalledOnce();
  });

  it("puts the update file next to the config named by --config", async () => {
    await harness.run(["--config", "custom/config.json", "config", "cli", "claude-code", "on"]);
    await harness.run(["--config", "custom/config.json", "config", "update-check", "on"]);
    await check(await openTui({ fetchLatest: registry() }, "--config", "custom/config.json"));
    expect(await harness.readJson(path.join(harness.project, "custom", "update.json"))).toEqual({ checkedAt: NOW, version: "999.0.0" });
    expect(await harness.exists(updateFile())).toBe(false);
  });

  it.each([
    ["the option is off", ["off"], {}],
    ["the option was never saved", [], {}],
    ["CI is set", ["on"], { CI: "true" }],
    ["NO_UPDATE_NOTIFIER is set", ["on"], { NO_UPDATE_NOTIFIER: "1" }],
  ])("asks nothing and reads or writes no update file when %s", async (_name, state, env) => {
    await harness.enable(["claude-code"]);
    for (const value of state) await harness.run(["config", "update-check", value]);
    const fetchLatest = registry();
    expect(await check(await openTui({ fetchLatest, env }))).toBeUndefined();
    expect(fetchLatest).not.toHaveBeenCalled();
    expect(await harness.exists(updateFile())).toBe(false);
  });

  it("asks nothing before the first save, even with the option stored as on", async () => {
    await harness.run(["config", "update-check", "on"]);
    const fetchLatest = registry();
    expect(await check(await openTui({ fetchLatest }))).toBeUndefined();
    expect(fetchLatest).not.toHaveBeenCalled();
  });

  it("is never run by a one-shot command", async () => {
    await harness.enable(["claude-code"]);
    await harness.run(["config", "update-check", "on"]);
    const fetchLatest = registry();
    for (const args of [["sync"], ["list"], ["list", "--no-sync"], ["config", "show"]]) await harness.run(args, { fetchLatest, listers: [fakeLister([]).lister] });
    expect(fetchLatest).not.toHaveBeenCalled();
    expect(await harness.exists(updateFile())).toBe(false);
  });
});
