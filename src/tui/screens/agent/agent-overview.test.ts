import { describe, expect, it } from "vitest";
import type { Provider } from "../../../catalog/catalog.js";
import type { SetupChoice } from "../../../config/setup.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import type { McpResult } from "../../../inventory/mcp/mcp-read.js";
import type { SkillsResult } from "../../../inventory/skills/skills-read.js";
import { NO_PROBE, applyUpdate, inventoryRows } from "../../../inventory/rows.js";
import type { ProbeState } from "../../../inventory/rows.js";
import { createVersionProbe } from "../../../inventory/probe.js";
import { providerSchema } from "../../../catalog/catalog.js";
import { agentOverview, overviewHasAccount, overviewReads } from "./agent-overview.js";
import type { AgentOverview, OverviewInput } from "./agent-overview.js";

const ALL: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills"] };
const CLAUDE: InventoryRow = { provider: "claude-code", installed: "yes", method: "native", version: "2.1.150", sessions: 6, lastUsed: "2026-12-07T11:41:00.000Z" };
const MCP: McpResult = {
  state: "read",
  "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "docs", type: "stdio", disabled: false }, { provider: "claude-code", name: "web", type: "http", disabled: false }] },
  codex: { state: "no-file" },
};
const SKILLS: SkillsResult = {
  state: "read",
  "claude-code": { state: "read", unreadable: false, skills: [{ provider: "claude-code", name: "pdf", source: "own" }, { provider: "claude-code", name: "pdf", source: "synced" }, { provider: "claude-code", name: "xlsx", source: "own" }] },
  codex: { state: "read", unreadable: true, skills: [] },
};

/** The CLI's own panel as label and value pairs, the way the page reads. */
const pairs = (overview: AgentOverview): [string, string][] => (overview.sections[0]?.lines ?? []).map((line) => [line.label, line.value]);
/** The account part has its own tests (`agent-overview-account.test.ts`): here the read found nothing to show, so only the shared rows are drawn. */
const overview = (input: Partial<OverviewInput> = {}): AgentOverview => agentOverview({ row: CLAUDE, saved: ALL, mcp: MCP, skills: SKILLS, account: { state: "not-checked" }, timeZone: "UTC", ...input });

describe("agentOverview", () => {
  it("shows everything for a checked CLI: how it was installed, the version, the sessions with the last use, the MCP servers and skills counted by name, and the config file's fixed name", () => {
    const shown = overview();
    expect(shown.title).toBe("Claude Code");
    expect(shown.note).toBeUndefined();
    expect(shown.status).toBeUndefined(); // Nothing runs.
    expect(shown.sections.map((section) => [section.key, section.title])).toEqual([["cli", "Claude Code"]]); // The account read found Claude Code not checked after all.
    expect(pairs(shown)).toEqual([
      ["Installed", "yes, native installer"], ["Version", "2.1.150"], ["Sessions", "6, last used 07/12/26 11:41"],
      ["MCP servers", "2"], ["Skills", "2"], ["Config", "~/.claude.json"],
    ]);
    expect(pairs(overview({ row: { ...CLAUDE, provider: "codex" }, account: undefined })).slice(2)).toEqual([
      ["Sessions", "6, last used 07/12/26 11:41"], ["MCP servers", "no config file"], ["Skills", "unreadable"], ["Config", "~/.codex/config.toml"],
    ]);
  });

  it.each([
    ["homebrew", "yes, with Homebrew"], ["npm", "yes, with npm"], ["nvm", "yes, with nvm"], ["native", "yes, native installer"], ["unknown", "yes"],
  ] as const)("says how it was installed: %s", (method, text) => {
    expect(pairs(overview({ row: { ...CLAUDE, method } }))[0]).toEqual(["Installed", text]);
  });

  it("draws a dim `-` while detection has not answered, says so on the status line, and drops the version of a program that was not found", () => {
    const detecting = overview({ row: { ...CLAUDE, installed: "", method: undefined, version: "checking" } });
    expect(detecting.sections[0]?.lines.slice(0, 2)).toEqual([
      { field: "installed", label: "Installed", value: "-", dim: true }, { field: "version", label: "Version", value: "-", dim: true },
    ]);
    expect(detecting.status).toEqual({ text: "Checking the installation...", busy: true });
    // The version check alone still runs: the same status line.
    expect(overview({ row: { ...CLAUDE, version: "checking" } }).status).toEqual({ text: "Checking the installation...", busy: true });
    // A CLI that is not checked has no version line, and only its detection counts.
    expect(overview({ row: { ...CLAUDE, version: "checking" }, saved: { clis: ["codex"], features: ALL.features } }).status).toBeUndefined();
    expect(overview({ row: { ...CLAUDE, installed: "" }, saved: { clis: ["codex"], features: ALL.features } }).status).toEqual({ text: "Checking the installation...", busy: true });
    const missing = pairs(overview({ row: { provider: "claude-code", installed: "not found", version: "", sessions: 0 } }));
    expect(missing.slice(0, 2)).toEqual([["Installed", "not found"], ["Sessions", "0"]]);
    expect(missing.map(([label]) => label)).not.toContain("Version");
  });

  it("shows the version texts Home shows: unknown after a failed check", () => {
    expect(pairs(overview({ row: { ...CLAUDE, version: "unknown" } }))[1]).toEqual(["Version", "unknown"]);
  });

  it("draws a dim `-` for a read that has not answered yet, says so on the status line, and the existing failure words when it failed", () => {
    const reading = overview({ mcp: undefined, skills: undefined });
    expect(reading.sections[0]?.lines.slice(3, 5)).toEqual([{ field: "mcp", label: "MCP servers", value: "-", dim: true }, { field: "skills", label: "Skills", value: "-", dim: true }]);
    expect(reading.status).toEqual({ text: "Reading MCP servers and skills...", busy: true });
    expect(overview({ skills: undefined }).status).toEqual({ text: "Reading MCP servers and skills...", busy: true });
    expect(overview({ mcp: undefined, saved: { clis: ALL.clis, features: ["sync", "skills"] } }).status).toBeUndefined(); // A feature that is off is not read.
    const failed = overview({ mcp: { state: "read", "claude-code": { state: "unreadable" }, codex: { state: "unreadable" } }, skills: { state: "read", "claude-code": { state: "read", unreadable: true, skills: [{ provider: "claude-code", name: "pdf", source: "own" }] }, codex: { state: "off" } } });
    expect(pairs(failed).slice(3, 5)).toEqual([["MCP servers", "unreadable"], ["Skills", "1, a folder is unreadable"]]);
  });

  it("says a feature is off from the saved setup, before any result: a result left by the MCP servers or Skills page is never shown then", () => {
    const off = overview({ saved: { clis: ALL.clis, features: ["sync"] } });
    expect(pairs(off).slice(3, 5)).toEqual([["MCP servers", "off (turn on Read MCP servers in Settings)"], ["Skills", "off (turn on Read skills in Settings)"]]);
    // A read that found the feature off after all (the config changed on disk) says the same.
    expect(pairs(overview({ mcp: { state: "not-checked" }, skills: { state: "not-checked" } })).slice(3, 5)).toEqual(pairs(off).slice(3, 5));
  });

  it("shows only what needs no setup for a CLI that is not checked, with one line that says so", () => {
    const unchecked = overview({ saved: { clis: ["codex"], features: ALL.features } });
    expect(pairs(unchecked)).toEqual([["Installed", "yes, native installer"], ["Sessions", "6, last used 07/12/26 11:41"]]);
    expect(unchecked.note).toBe("Claude Code is not checked in Settings.");
    expect(unchecked.sections.map((section) => section.key)).toEqual(["cli"]); // No Account or Usage limits panel.
    expect(overview({ saved: undefined }).note).toBe("Claude Code is not checked in Settings.");
  });

  it("has no MCP servers, Skills, or Config line for OpenCode, which Jarbas has no reader for", () => {
    const opencode = overview({ row: { provider: "opencode", installed: "yes", method: "native", version: "2.4.2", sessions: 0 } });
    expect(opencode.title).toBe("OpenCode");
    expect(pairs(opencode)).toEqual([["Installed", "yes, native installer"], ["Version", "2.4.2"], ["Sessions", "0"]]);
    expect(opencode.sections.map((section) => section.key)).toEqual(["cli"]);
    expect(opencode.status).toBeUndefined();
  });

  it("carries no path but the fixed config file names", () => {
    for (const provider of ["claude-code", "codex", "opencode"] as const) {
      const text = JSON.stringify(overview({ row: { ...CLAUDE, provider } }));
      // The date has slashes between digits; a path has a slash before a name, a dot, or a tilde.
      expect(text.replace(/~\/\.claude\.json|~\/\.codex\/config\.toml/g, ""), provider).not.toMatch(/~|\/[A-Za-z._]|\\/);
    }
  });
});

describe("the path of a CLI, from detection to the page", () => {
  it("never reaches the Home rows or the overview: only the install label does", async () => {
    const found: Record<Provider, string> = { "claude-code": "/Users/someone/.local/bin/claude", codex: "/opt/homebrew/bin/codex", opencode: "/Users/someone/.opencode/bin/opencode" };
    const real: Record<Provider, string> = {
      "claude-code": "/Users/someone/.local/share/claude/versions/2.1.150",
      codex: "/opt/homebrew/Caskroom/codex/0.167.2/codex-aarch64-apple-darwin",
      opencode: "/Users/someone/.opencode/bin/opencode-real",
    };
    const probe = createVersionProbe({
      listers: providerSchema.options.map((provider) => ({ provider, detect: async () => ({ cli: "found" as const, path: found[provider] }), list: async () => ({ sessions: [], skipped: 0 }) })),
      detectTimeoutMs: 50, allowed: async () => new Set(providerSchema.options), checkVersion: async () => "1.2.3",
      realpath: async (file) => real[providerSchema.options.find((provider) => found[provider] === file) ?? "claude-code"],
    });
    let state: ProbeState = NO_PROBE;
    await probe((update) => { state = applyUpdate(state, update); }, new AbortController().signal);
    const rows = inventoryRows([], state);
    const pages = rows.map((row) => agentOverview({ row, saved: ALL, mcp: undefined, skills: undefined }));
    expect(pages.map((page) => page.sections[0]?.lines[0]?.value)).toEqual(["yes, native installer", "yes, with Homebrew", "yes, native installer"]);
    const text = JSON.stringify({ state, rows, pages });
    for (const file of [...Object.values(found), ...Object.values(real)]) expect(text).not.toContain(file);
    expect(text).not.toMatch(/\/Users\/|\/opt\/|\.local|Caskroom/);
  });
});

describe("overviewReads and overviewHasAccount", () => {
  it.each<[string, SetupChoice | undefined, Provider, string[], boolean]>([
    ["both and the account for a checked Claude Code with both features", ALL, "claude-code", ["mcp", "skills"], true],
    ["both and the account for a checked Codex with both features", ALL, "codex", ["mcp", "skills"], true],
    ["the account for a checked Codex with no feature on", { clis: ["codex"], features: [] }, "codex", [], true],
    ["no account for a Codex that is not checked", { clis: ["claude-code"], features: ALL.features }, "codex", [], false],
    ["no account before the first save", undefined, "codex", [], false],
    ["none for OpenCode, which has no reader", ALL, "opencode", [], false],
    ["none for a CLI that is not checked", { clis: ["codex"], features: ALL.features }, "claude-code", [], false],
    ["only the feature that is on, and the account", { clis: ALL.clis, features: ["skills"] }, "claude-code", ["skills"], true],
    ["the account alone with no feature on", { clis: ALL.clis, features: ["sync"] }, "claude-code", [], true],
    ["none before the first save", undefined, "claude-code", [], false],
  ])("starts %s", (_name, saved, provider, reads, account) => {
    expect(overviewReads(saved, provider)).toEqual(reads); // The account is never one of them: the app's store reads it.
    expect(overviewHasAccount(saved, provider)).toBe(account);
  });
});
