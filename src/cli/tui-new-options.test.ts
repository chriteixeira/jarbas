import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, NOW, fakeLister } from "../../test/cli-harness.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

const harness = new CliHarness();
beforeEach(async () => { await harness.setup(); });
afterEach(() => harness.teardown());

/** A config saved by 0.0.1: no offered list, no update answer. */
const OLD = { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW } };

async function writeConfig(content: unknown): Promise<void> {
  await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
  await fs.writeFile(harness.configFile, JSON.stringify(content));
}

async function openTui(): Promise<TuiProps> {
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  await harness.program({ runTui, isTerminal: () => true, listers: [] }).parseAsync(["node", "jarbas", "tui"]);
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return props;
}

const shown = async (): Promise<unknown> => JSON.parse(await harness.run(["config", "show"]));

describe("jarbas tui: the options an update turned on", () => {
  it("names the new options of a 0.0.1 setup, records them in config.json without changing any option, and names none at the next start", async () => {
    await writeConfig(OLD);
    const before = await shown();
    const first = await openTui();
    expect(first.newOptions).toEqual(["running", "limits", "checkUpdates"]);
    expect(await harness.readJson(harness.configFile)).toEqual(OLD); // Starting writes nothing: the app records once it has drawn the line.
    await first.announce?.(first.newOptions ?? []);
    expect(await harness.readJson(harness.configFile)).toEqual({ ...OLD, announced: ["running", "limits", "checkUpdates"] });
    expect(await shown()).toEqual({ ...(before as object), announced: ["running", "limits", "checkUpdates"] }); // Every option counts as before.
    const second = await openTui();
    expect(second.newOptions).toEqual([]);
    expect(second.setup).toEqual(first.setup);
    expect(second.checkUpdates).toBe(first.checkUpdates);
  });

  it("names none on a first start, with no config file, and none for a setup saved by this version", async () => {
    expect((await openTui()).newOptions).toEqual([]);
    await (await openTui()).saveSetup({ clis: ["claude-code"], features: ["sync"] }, true, true);
    expect((await openTui()).newOptions).toEqual([]);
  });

  it("rejects when config.json cannot be written and leaves it as it was", async () => {
    await writeConfig(OLD);
    await fs.writeFile(`${harness.configFile}.lock`, "owned by another writer", { mode: 0o600 });
    const props = await openTui();
    await expect(props.announce?.(props.newOptions ?? [])).rejects.toThrow("Config is locked");
    expect(await harness.readJson(harness.configFile)).toEqual(OLD);
  });

  it("is never written by a command: config, list, and sync leave the announced list absent", async () => {
    await writeConfig(OLD);
    const commands = [["config", "show"], ["list"], ["sync"], ["config", "sync-mode", "manual"], ["config", "update-check", "on"], ["config", "cli", "codex", "on"], ["config", "feature", "mcp", "on"]];
    const { lister, list } = fakeLister([]);
    for (const args of commands) {
      await harness.run(args, { listers: [lister] });
      expect(await harness.readJson(harness.configFile), args.join(" ")).not.toHaveProperty("announced");
    }
    expect(list).toHaveBeenCalled(); // `list` and `sync` ran their sync.
  });

  it("keeps the announced list through every command that writes config.json, so the line does not come back", async () => {
    await writeConfig({ ...OLD, announced: ["running", "limits", "checkUpdates"] });
    for (const args of [["config", "sync-mode", "manual"], ["config", "update-check", "off"], ["config", "cli", "codex", "on"], ["config", "feature", "mcp", "on"], ["config", "include", "add", "/work"]]) {
      await harness.run(args);
      expect(await harness.readJson(harness.configFile), args.join(" ")).toMatchObject({ announced: ["running", "limits", "checkUpdates"] });
    }
    expect((await openTui()).newOptions).toEqual([]);
  });
});
