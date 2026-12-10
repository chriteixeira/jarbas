import { describe, expect, it } from "vitest";
import { allowedProviders, allows, defaultChoice, defaultSetup, savedSetup, setupSchema, withCli, withFeature } from "./setup.js";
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

  it("reads a setup saved by an earlier version, which has no running feature, as valid and with Show running sessions off", () => {
    const earlier = setupSchema.parse({ saved: true, clis: ["claude-code"], features: ["sync", "mcp", "skills"], savedAt: NOW });
    expect(allows(earlier, "running", "claude-code")).toBe(false);
    expect(allows(earlier, "sync", "claude-code")).toBe(true);
  });
});

describe("defaultChoice", () => {
  it("checks the found stable CLIs, Read sessions, and Show running sessions, and leaves an experimental CLI and the other Read features unchecked", () => {
    expect(defaultChoice(new Set(["claude-code", "codex", "opencode"]))).toEqual({ clis: ["claude-code", "codex"], features: ["sync", "running"] });
  });

  it("leaves a CLI that was not found unchecked", () => {
    expect(defaultChoice(new Set(["codex"]))).toEqual({ clis: ["codex"], features: ["sync", "running"] });
    expect(defaultChoice(new Set())).toEqual({ clis: [], features: ["sync", "running"] });
  });
});

describe("withCli and withFeature", () => {
  it("save a fresh setup with only what was named, even when it is an off", () => {
    expect(withCli(defaultSetup(), "codex", true, NOW)).toEqual({ saved: true, clis: ["codex"], features: [], savedAt: NOW });
    expect(withFeature(defaultSetup(), "mcp", false, NOW)).toEqual({ saved: true, clis: [], features: [], savedAt: NOW });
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
