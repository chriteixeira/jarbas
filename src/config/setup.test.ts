import { describe, expect, it } from "vitest";
import { DEFAULT_WHEN_NOT_OFFERED, OPTIONS, allowedProviders, allows, choiceSetup, defaultChoice, defaultSetup, effectiveCheckUpdates, effectiveFeatures, isChecked, newOptions, savedSetup, setupSchema, withAnnounced, withCli, withFeature } from "./setup.js";
import type { Action, Setup } from "./setup.js";
import { providerSchema } from "../catalog/catalog.js";

const NOW = "2026-12-02T10:00:00.000Z";
const saved = (clis: Setup["clis"], features: Setup["features"]): Setup => savedSetup({ clis, features }, NOW);

describe("allows: an action runs only when its CLI and its feature are both checked", () => {
  const cases: [string, Setup, Action, boolean][] = [
    ["nothing is saved, even with everything checked", { ...saved(["codex"], ["sync", "mcp"]), saved: false }, "sync", false],
    ["the version check, nothing saved", { ...saved(["codex"], []), saved: false }, "version", false],
    ["both checked: sync", saved(["codex"], ["sync"]), "sync", true],
    ["both checked: mcp", saved(["codex"], ["mcp"]), "mcp", true],
    ["the CLI is not checked: sync", saved(["claude-code"], ["sync"]), "sync", false],
    ["the CLI is not checked: mcp", saved(["claude-code"], ["mcp"]), "mcp", false],
    ["the feature is not checked: sync", saved(["codex"], ["mcp"]), "sync", false],
    ["the feature is not checked: mcp", saved(["codex"], ["sync"]), "mcp", false],
    ["both checked: skills", saved(["codex"], ["skills"]), "skills", true],
    ["the CLI is not checked: skills", saved(["claude-code"], ["skills"]), "skills", false],
    ["the feature is not checked: skills", saved(["codex"], ["sync", "mcp"]), "skills", false],
    ["both checked: running", saved(["codex"], ["running"]), "running", true],
    ["the CLI is not checked: running", saved(["claude-code"], ["running"]), "running", false],
    ["the feature is not checked: running", saved(["codex"], ["sync", "mcp", "skills"]), "running", false],
    ["nothing is saved: running", { ...saved(["codex"], ["running"]), saved: false }, "running", false],
    ["both checked: limits", saved(["codex"], ["limits"]), "limits", true],
    ["the CLI is not checked: limits", saved(["claude-code"], ["limits"]), "limits", false],
    ["the feature is not checked: limits", saved(["codex"], ["sync", "mcp", "skills", "running"]), "limits", false],
    ["nothing is saved: limits", { ...saved(["codex"], ["limits"]), saved: false }, "limits", false],
    ["the version check needs the CLI only", saved(["codex"], []), "version", true],
    ["the version check of an unchecked CLI", saved(["claude-code"], ["sync", "mcp"]), "version", false],
    ["the account read needs the CLI only", saved(["codex"], []), "account", true],
    ["the account read of an unchecked CLI", saved(["claude-code"], ["sync", "mcp", "skills"]), "account", false],
    ["the account read, nothing saved", { ...saved(["codex"], ["sync"]), saved: false }, "account", false],
  ];
  it.each(cases)("%s", (_name, setup, action, expected) => {
    expect(allows(setup, action, "codex")).toBe(expected);
  });

  it("lists the providers an action is allowed for, in the given order", () => {
    expect(allowedProviders(saved(["opencode", "claude-code"], ["sync"]), "sync", providerSchema.options)).toEqual(["claude-code", "opencode"]);
    expect(allowedProviders(defaultSetup(), "version", providerSchema.options)).toEqual([]);
  });

  it("reads a setup saved by 0.0.1 (no offered list, no running or limits feature) with Show running sessions and Show usage limits on, and Read MCP servers and Read skills off as stored", () => {
    const earlier = setupSchema.parse({ saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW });
    expect(allows(earlier, "running", "claude-code")).toBe(true);
    expect(allows(earlier, "limits", "claude-code")).toBe(true);
    expect(allows({ ...earlier, offered: ["sync", "mcp", "skills", "running", "syncOnStart", "checkUpdates"] }, "limits", "claude-code")).toBe(true); // Saved before Show usage limits existed.
    expect(allows({ ...earlier, offered: [...OPTIONS] }, "limits", "claude-code")).toBe(false); // Offered and left unchecked.
    expect(allows(earlier, "sync", "claude-code")).toBe(true);
    expect(allows(earlier, "mcp", "claude-code")).toBe(false);
    expect(allows(earlier, "skills", "claude-code")).toBe(false);
    expect(allows({ ...earlier, saved: false }, "running", "claude-code")).toBe(false);
  });

  it("allows nothing before the first save, whatever the defaults", () => {
    const unsaved: Setup = { saved: false, clis: ["claude-code"], features: [] };
    for (const action of ["sync", "mcp", "skills", "running", "limits", "version", "account"] as const) expect(allows(unsaved, action, "claude-code"), action).toBe(false);
  });
});

describe("isChecked: an option a saved setup was never offered", () => {
  const OLD: Setup = { saved: true, clis: [], features: [] }; // 0.0.1: no offered list.
  it.each(OPTIONS.map((option) => [option] as const))("%s: the stored answer wins, else the default only when never offered", (option) => {
    expect(isChecked(OLD, option, true)).toBe(true);
    expect(isChecked(OLD, option, false)).toBe(false);
    expect(isChecked({ ...OLD, offered: [option] }, option, undefined)).toBe(false);
    expect(isChecked({ ...OLD, offered: [] }, option, undefined)).toBe(DEFAULT_WHEN_NOT_OFFERED[option]);
    expect(isChecked({ ...OLD, saved: false, offered: [] }, option, undefined)).toBe(false);
  });

  it("starts Show running sessions, Show usage limits, and Check for updates checked for a setup from 0.0.1, and keeps the options 0.0.1 had as stored", () => {
    expect(effectiveFeatures({ ...OLD, features: ["mcp"] })).toEqual(["mcp", "running", "limits"]);
    expect(effectiveCheckUpdates({ setup: OLD })).toBe(true);
    expect(DEFAULT_WHEN_NOT_OFFERED).toMatchObject({ running: true, limits: true, checkUpdates: true, sync: false, mcp: false, skills: false });
  });

  it("ignores an offered option this version does not know", () => {
    const parsed = setupSchema.parse({ ...OLD, offered: ["voice", "sync"] });
    expect(parsed.offered).toEqual(["sync"]);
    expect(effectiveFeatures(parsed)).toEqual(["running", "limits"]);
  });

  it("reads a choice of the Setup screen as fully answered: nothing is inferred", () => {
    expect(allows(choiceSetup({ clis: ["claude-code"], features: ["sync"] }), "running", "claude-code")).toBe(false);
    expect(choiceSetup(undefined)).toEqual(defaultSetup());
  });
});

describe("newOptions: the options an update turned on that Home names once", () => {
  const OLD: Setup = { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW }; // 0.0.1: no offered list.
  const BEFORE_LIMITS: Setup = { ...saved(["claude-code"], ["sync"]), offered: OPTIONS.filter((option) => option !== "limits") };
  it.each<[string, Parameters<typeof newOptions>[0], string[]]>([
    ["a setup saved by 0.0.1: every option added since that starts checked, in the Setup order", { setup: OLD }, ["running", "limits", "checkUpdates"]],
    ["a setup saved before Show usage limits existed: that one", { setup: BEFORE_LIMITS }, ["limits"]],
    ["a setup saved by this version: none", { setup: saved(["claude-code"], ["sync"]) }, []],
    ["a setup saved by this version with nothing checked: none, unchecked is an answer", { setup: saved([], []) }, []],
    ["a first run, nothing saved: none (the Setup screen shows every option)", { setup: defaultSetup() }, []],
    ["a first run with an offered list missing options: still none", { setup: { ...defaultSetup(), offered: [] } }, []],
    ["an option never offered whose default is off (Read MCP servers): not named", { setup: { ...OLD, offered: OPTIONS.filter((option) => option !== "mcp") } }, []],
    ["a feature never offered but stored as checked (an answer of its own): not named", { setup: { ...OLD, features: ["sync", "running"] } }, ["limits", "checkUpdates"]],
    ["Check for updates answered on the command line (on or off) without an offered list: not named", { setup: OLD, checkUpdates: false }, ["running", "limits"]],
    ["Check for updates answered on, too", { setup: OLD, checkUpdates: true }, ["running", "limits"]],
    ["the options Home already named: not named again", { setup: OLD, announced: ["running", "checkUpdates"] }, ["limits"]],
    ["all of them named: none", { setup: OLD, announced: ["checkUpdates", "limits", "running"] }, []],
  ])("%s", (_name, input, expected) => {
    expect(newOptions(input)).toEqual(expected);
  });

  it("names only options that count as checked, so recording them as announced changes no option", () => {
    for (const option of newOptions({ setup: OLD })) expect(isChecked(OLD, option, undefined), option).toBe(true);
    expect(effectiveFeatures(OLD)).toEqual(["sync", "running", "limits"]);
    expect(effectiveCheckUpdates({ setup: OLD })).toBe(true);
  });
});

describe("withAnnounced", () => {
  it("adds the options not in the list yet, after the ones it has, once each", () => {
    expect(withAnnounced(undefined, ["running", "limits"])).toEqual(["running", "limits"]);
    expect(withAnnounced(["limits"], ["running", "limits", "running"])).toEqual(["limits", "running"]);
  });

  it("reports nothing to write, as undefined, when the list already holds them all or there are none", () => {
    expect(withAnnounced(["running", "limits"], ["limits"])).toBeUndefined();
    expect(withAnnounced(undefined, [])).toBeUndefined();
  });
});

describe("defaultChoice", () => {
  it("checks the found stable CLIs, Read sessions, Show running sessions, and Show usage limits, and leaves an experimental CLI and the other Read features unchecked", () => {
    expect(defaultChoice(new Set(["claude-code", "codex", "opencode"]))).toEqual({ clis: ["claude-code", "codex"], features: ["sync", "running", "limits"] });
  });

  it("leaves a CLI that was not found unchecked", () => {
    expect(defaultChoice(new Set(["codex"]))).toEqual({ clis: ["codex"], features: ["sync", "running", "limits"] });
    expect(defaultChoice(new Set())).toEqual({ clis: [], features: ["sync", "running", "limits"] });
  });
});

describe("withCli and withFeature", () => {
  it("save a fresh setup with only what was named, even when it is an off, with every option answered", () => {
    expect(withCli(defaultSetup(), "codex", true, NOW)).toEqual({ saved: true, clis: ["codex"], features: [], offered: [...OPTIONS], savedAt: NOW });
    expect(withFeature(defaultSetup(), "mcp", false, NOW)).toEqual({ saved: true, clis: [], features: [], offered: [...OPTIONS], savedAt: NOW });
  });

  it("on a setup from 0.0.1: a CLI change keeps it without an offered list, a feature change marks only that feature offered", () => {
    const old: Setup = { saved: true, clis: ["claude-code"], features: ["sync"], savedAt: NOW };
    expect(withCli(old, "codex", true, NOW)).toEqual({ ...old, clis: ["claude-code", "codex"] });
    expect(withFeature(old, "running", false, NOW)).toEqual({ ...old, offered: ["sync", "mcp", "skills", "syncOnStart", "running"] });
    expect(withFeature(old, "running", true, NOW)).toEqual({ ...old, features: ["sync", "running"], offered: ["sync", "mcp", "skills", "syncOnStart", "running"] });
    expect(withFeature(old, "mcp", false, NOW)).toBeUndefined();
  });

  it("add and remove one item and keep the rest", () => {
    const before = saved(["claude-code"], ["sync"]);
    expect(withCli(before, "codex", true, NOW)?.clis).toEqual(["claude-code", "codex"]);
    expect(withCli(before, "claude-code", false, NOW)).toMatchObject({ clis: [], features: ["sync"] });
    expect(withFeature(before, "mcp", true, NOW)).toMatchObject({ clis: ["claude-code"], features: ["sync", "mcp"] });
    expect(withFeature(before, "sync", false, NOW)).toMatchObject({ clis: ["claude-code"], features: [] });
  });

  it("report no change, as undefined, when a saved setup already has the answer", () => {
    const before = saved(["claude-code"], ["sync"]);
    expect(withCli(before, "claude-code", true, "later")).toBeUndefined();
    expect(withCli(before, "codex", false, "later")).toBeUndefined();
    expect(withFeature(before, "sync", true, "later")).toBeUndefined();
    expect(withFeature(before, "mcp", false, "later")).toBeUndefined();
  });
});
