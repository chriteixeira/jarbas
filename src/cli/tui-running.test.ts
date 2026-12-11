import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { SessionLister } from "../providers/types.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

const harness = new CliHarness();
beforeEach(async () => { await harness.setup(); });
afterEach(() => harness.teardown());

const PROGRAM = "/opt/jarbas-test/bin/claude";
const ID = "0b9c4a52-6f1e-4c43-9a3e-1f2d3c4b5a69";
const ANSWER = JSON.stringify([{ cwd: "/Users/someone/secret", kind: "interactive", name: "secret name", pid: 4242, sessionId: ID, startedAt: 1, status: "busy" }]);

/** A Claude Code lister whose program is found at `PROGRAM`. It never lists: the running read only asks for the path. */
const claude: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: PROGRAM }), list: async () => ({ sessions: [], skipped: 0 }) };

/** A fake `claude agents --json` that answers `ANSWER` and records every start. */
const fakeAgents = () => scriptedOpencode(() => ({ stdout: ANSWER }));

async function openTui(deps: Parameters<CliHarness["program"]>[0] = {}): Promise<TuiProps> {
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  await harness.program({ runTui, isTerminal: () => true, listers: [claude], ...deps }).parseAsync(["node", "jarbas", "tui"]);
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return props;
}

/** Writes the config file by hand: a file of 0.0.1, or one that cannot be read. */
async function writeConfig(text: string): Promise<void> {
  await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
  await fs.writeFile(harness.configFile, text);
}

const ask = async (props: TuiProps) => props.running?.(new AbortController().signal);

describe("jarbas tui: Show running sessions", () => {
  it("starts the found claude with exactly agents --json when the CLI and the feature are checked, and keeps only ID, process ID, and status", async () => {
    await harness.enable(["claude-code"], ["sync", "running"]);
    const agents = fakeAgents();
    const result = await ask(await openTui({ runningSpawn: agents.spawnProcess }));
    expect(result).toEqual([{ provider: "claude-code", nativeId: ID, pid: 4242, status: "busy" }]);
    expect(agents.calls).toEqual([{ command: PROGRAM, args: ["agents", "--json"] }]);
    expect(JSON.stringify(result)).not.toMatch(/secret|interactive|opt\/jarbas-test/);
  });

  it.each([
    ["no setup was saved", async () => undefined],
    ["the feature is off", async () => { await harness.enable(["claude-code"], ["sync"]); }],
    ["the feature was turned off again", async () => { await harness.enable(["claude-code"], ["running"]); await harness.run(["config", "feature", "running", "off"]); }],
    ["Claude Code is not checked", async () => { await harness.enable(["codex"], ["sync", "running"]); }],
    ["the config cannot be read", async () => { await harness.run(["config", "feature", "running", "on"]); await writeConfig("{ not json"); }],
  ])("starts nothing and is empty when %s", async (_name, arrange) => {
    await arrange();
    const agents = fakeAgents();
    expect(await ask(await openTui({ runningSpawn: agents.spawnProcess }))).toEqual([]);
    expect(agents.calls).toEqual([]);
  });

  it("reads a config saved by 0.0.1, which was never offered the feature, as on: the read starts and Settings shows it checked", async () => {
    await writeConfig(JSON.stringify({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: "2026-11-18T12:00:00.000Z" } }));
    const agents = fakeAgents();
    const props = await openTui({ runningSpawn: agents.spawnProcess });
    expect(props.setup).toEqual({ clis: ["claude-code"], features: ["sync", "running", "limits"] });
    expect(await ask(props)).toHaveLength(1);
    expect(agents.calls).toEqual([{ command: PROGRAM, args: ["agents", "--json"] }]);
  });

  it("keeps it off after Settings saves it unchecked, across a reload", async () => {
    await writeConfig(JSON.stringify({ version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: "2026-11-18T12:00:00.000Z" } }));
    await (await openTui()).saveSetup({ clis: ["claude-code"], features: ["sync"] }, true, false);
    expect(await harness.readJson(harness.configFile)).toMatchObject({ checkUpdates: false, setup: { features: ["sync"], offered: ["sync", "mcp", "skills", "running", "limits", "syncOnStart", "checkUpdates"] } });
    const agents = fakeAgents();
    const props = await openTui({ runningSpawn: agents.spawnProcess });
    expect(props.setup).toEqual({ clis: ["claude-code"], features: ["sync"] });
    expect(props.checkUpdates).toBe(false);
    expect(await ask(props)).toEqual([]);
    expect(agents.calls).toEqual([]);
  });

  it("starts nothing when claude is not found on PATH", async () => {
    await harness.enable(["claude-code"], ["running"]);
    const agents = fakeAgents();
    const missing: SessionLister = { ...claude, detect: async () => ({ cli: "not-found" }) };
    expect(await ask(await openTui({ runningSpawn: agents.spawnProcess, listers: [missing] }))).toEqual([]);
    expect(agents.calls).toEqual([]);
  });

  it("reads the config again on each read, so a change made since the start counts", async () => {
    await harness.enable(["claude-code"], ["running"]);
    const agents = fakeAgents();
    const props = await openTui({ runningSpawn: agents.spawnProcess });
    await harness.run(["config", "feature", "running", "off"]);
    expect(await ask(props)).toEqual([]);
    expect(agents.calls).toEqual([]);
  });

  it("is never asked by the one-shot commands, with the feature on", async () => {
    await harness.enable(["claude-code"], ["sync", "running"]);
    const agents = fakeAgents();
    const deps = { runningSpawn: agents.spawnProcess, listers: [claude] };
    await harness.run(["list"], deps);
    await harness.run(["list", "--json"], deps);
    await harness.run(["sync"], deps);
    await harness.run(["config", "show"], deps);
    await harness.run(["config", "feature", "running", "on"], deps);
    expect(agents.calls).toEqual([]);
  });

  it("is a feature of `jarbas config feature`: on and off write it like the others", async () => {
    await harness.enable(["claude-code"], []);
    await harness.run(["config", "feature", "running", "on"]);
    expect(await harness.readJson(harness.configFile)).toMatchObject({ setup: { features: ["running"] } });
    await harness.run(["config", "feature", "running", "off"]);
    expect(await harness.readJson(harness.configFile)).toMatchObject({ setup: { features: [] } });
  });
});
