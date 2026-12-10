import { providerSchema } from "../catalog/catalog.js";
import type { CatalogEntry, Provider } from "../catalog/catalog.js";
import { MCP_UNREADABLE } from "./mcp/mcp-read.js";
import type { McpResult } from "./mcp/mcp-read.js";
import { SKILLS_PROVIDERS, skillsFailed } from "./skills/skills-read.js";
import type { SkillsResult } from "./skills/skills-read.js";
import { ACCOUNT_FAILED } from "./account/account-read.js";
import type { AccountResult } from "./account/account-read.js";
import type { VersionUpdate, VersionResult } from "./probe.js";
import type { InstallMethod } from "../providers/install-method.js";

/** What the probe has reported for one provider so far. A field that is not set yet is still being checked. */
interface ProviderProbe {
  installed?: boolean;
  /** How the program was installed, a fixed label: set with `installed` when it was found. Never a path. */
  method?: InstallMethod;
  version?: VersionResult;
}

/**
 * The results of the areas that read on open, by area (a result that is not set yet means the area is still being checked). `account` is read only by
 * Claude Code's and Codex's overviews, and is dropped when that page closes (see `useInventoryProbe`).
 */
export interface AreaResults {
  mcp: McpResult;
  skills: SkillsResult;
  account: AccountResult;
}
export type AreaKey = keyof AreaResults;

type Versions = Partial<Record<Provider, ProviderProbe>>;

/** What the probes have reported: the version checks by provider, and the result of each area, as separate fields, so restarting one never copies the others. */
export type ProbeState = Readonly<{ versions: Readonly<Versions> } & Partial<AreaResults>>;

/** One row of the CLI table on Home, as plain text and numbers. */
export interface InventoryRow {
  provider: Provider;
  /** `yes`, `not found`, or empty while detection has not answered. */
  installed: string;
  /** How the program was installed (a fixed label, never a path), when it was found. Only the agent overview shows it; Home says `yes`. */
  method?: InstallMethod;
  /** The version, `unknown`, `not checked`, `checking`, or empty when the program was not found. */
  version: string;
  /** Catalog entries of the provider that are not marked missing. Archived ones count. */
  sessions: number;
  /** The newest activity time among those entries (ISO), or undefined when there are none. */
  lastUsed?: string;
}

export const NO_PROBE: ProbeState = { versions: {} };

/** The state after one update of the version checks. */
export function applyUpdate(state: ProbeState, update: VersionUpdate): ProbeState {
  const before = state.versions[update.provider] ?? {};
  const after: ProviderProbe = "installed" in update ? { ...before, installed: update.installed, method: update.method } : { ...before, version: update.version };
  return { ...state, versions: { ...state.versions, [update.provider]: after } };
}

/**
 * The state when the version checks ended without answering (the probe itself failed, or the run was stopped before a handoff):
 * every version that is still being checked becomes `unknown`, so nothing stays on `checking`. What was reported is kept, and the
 * same object comes back when there is nothing to settle.
 */
export function failVersions(state: ProbeState): ProbeState {
  if (providerSchema.options.every((provider) => state.versions[provider]?.version !== undefined)) return state;
  const versions: Versions = { ...state.versions };
  for (const provider of providerSchema.options) {
    const probe = versions[provider] ?? {};
    if (probe.version === undefined) versions[provider] = { ...probe, version: { state: "unknown" } };
  }
  return { ...state, versions };
}

/** The state when the version checks start again: every provider is `checking`, and the areas' results are left alone. */
export function restartVersions(state: ProbeState): ProbeState {
  return { ...state, versions: {} };
}

/** The state with one area's result set, or (`undefined`) the area `checking` again. The versions and the other area are left alone. */
export function withArea<K extends AreaKey>(state: ProbeState, area: K, result: AreaResults[K] | undefined): ProbeState {
  return { ...state, [area]: result };
}

/**
 * What an area shows when its read threw, which it never does: nothing is known about which CLIs were allowed, so every CLI of the area
 * is `unreadable`.
 */
const AREA_FAILED: AreaResults = {
  mcp: { state: "read", ...MCP_UNREADABLE },
  skills: { state: "read", ...skillsFailed(new Set(SKILLS_PROVIDERS)) },
  account: { state: "read", ...ACCOUNT_FAILED },
};

/** The state when an area's read itself failed: an area that is still being checked becomes `unreadable`, and a result is kept. */
export function failArea(state: ProbeState, area: AreaKey): ProbeState {
  return state[area] === undefined ? withArea(state, area, AREA_FAILED[area]) : state;
}

function installedText(probe: ProviderProbe): string {
  if (probe.installed === undefined) return "";
  return probe.installed ? "yes" : "not found";
}

function versionText(probe: ProviderProbe): string {
  const result = probe.version;
  if (result === undefined) return "checking";
  switch (result.state) {
    case "version": return result.version;
    case "unknown": return "unknown";
    case "not-checked": return "not checked";
    case "none": return "";
  }
}

/** The moment an entry was last active: the same date the session list shows. */
function activity(entry: CatalogEntry): string {
  return entry.native?.updatedAt ?? entry.updatedAt;
}

/**
 * One row per provider in the fixed order. The count and the last use come from the entries the screen
 * already holds (missing ones excluded, archived ones included); nothing is read.
 */
export function inventoryRows(entries: readonly CatalogEntry[], state: ProbeState): InventoryRow[] {
  return providerSchema.options.map((provider) => {
    const own = entries.filter((entry) => entry.provider === provider && !entry.missing);
    let newest: { iso: string; time: number } | undefined;
    for (const entry of own) {
      const iso = activity(entry);
      const time = Date.parse(iso);
      if (!Number.isNaN(time) && (newest === undefined || time > newest.time)) newest = { iso, time };
    }
    const probe = state.versions[provider] ?? {};
    return {
      provider, installed: installedText(probe), ...(probe.method === undefined ? {} : { method: probe.method }), version: versionText(probe), sessions: own.length,
      ...(newest !== undefined ? { lastUsed: newest.iso } : {}),
    };
  });
}
