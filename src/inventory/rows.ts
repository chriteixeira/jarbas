import { providerSchema } from "../catalog/catalog.js";
import type { CatalogEntry, Provider } from "../catalog/catalog.js";
import { MCP_UNREADABLE } from "./mcp-read.js";
import type { McpResult } from "./mcp-read.js";
import { SKILLS_UNREADABLE } from "./skills-read.js";
import type { SkillsResult } from "./skills-read.js";
import type { ProbeUpdate, VersionResult } from "./probe.js";

/** What the probe has reported for one provider so far. A field that is not set yet is still being checked. */
interface ProviderProbe {
  installed?: boolean;
  version?: VersionResult;
}
/** The providers' results, `mcp`: what the MCP config files came to, and `skills`: what the skill folders came to (not set yet means the block is still being checked). */
export type ProbeState = Readonly<Partial<Record<Provider, ProviderProbe>> & { mcp?: McpResult; skills?: SkillsResult }>;

type MutableState = Partial<Record<Provider, ProviderProbe>> & { mcp?: McpResult; skills?: SkillsResult };

/** One row of the CLI table on Home, as plain text and numbers. */
export interface InventoryRow {
  provider: Provider;
  /** `yes`, `not found`, or empty while detection has not answered. */
  installed: string;
  /** The version, `unknown`, `not checked`, `checking`, or empty when the program was not found. */
  version: string;
  /** Catalog entries of the provider that are not marked missing. Archived ones count. */
  sessions: number;
  /** The newest activity time among those entries (ISO), or undefined when there are none. */
  lastUsed?: string;
}

export const NO_PROBE: ProbeState = {};

/** The state after one update. */
export function applyUpdate(state: ProbeState, update: ProbeUpdate): ProbeState {
  if ("mcp" in update) return { ...state, mcp: update.mcp };
  if ("skills" in update) return { ...state, skills: update.skills };
  const before = state[update.provider] ?? {};
  const after = "installed" in update ? { ...before, installed: update.installed } : { ...before, version: update.version };
  return { ...state, [update.provider]: after };
}

/**
 * The state when the version checks ended without answering (the probe itself failed, or the run was stopped before a handoff):
 * every version that is still being checked becomes `unknown`, so nothing stays on `checking`. What was reported is kept, and the
 * same object comes back when there is nothing to settle.
 */
export function failVersions(state: ProbeState): ProbeState {
  if (providerSchema.options.every((provider) => state[provider]?.version !== undefined)) return state;
  const next: MutableState = { ...state };
  for (const provider of providerSchema.options) {
    const probe = state[provider] ?? {};
    if (probe.version === undefined) next[provider] = { ...probe, version: { state: "unknown" } };
  }
  return next;
}

/** The state when the MCP read itself failed: a block that is still being checked becomes `unreadable`. */
export function failMcp(state: ProbeState): ProbeState {
  return state.mcp === undefined ? { ...state, mcp: MCP_UNREADABLE } : state;
}

/** The state without one block's result, so that block is `checking` again. */
function without(state: ProbeState, block: "mcp" | "skills"): ProbeState {
  const next: MutableState = { ...state };
  delete next[block];
  return next;
}

/** The state when the Skills listing itself failed: an area that is still being checked becomes `unreadable`. */
export function failSkills(state: ProbeState): ProbeState {
  return state.skills === undefined ? { ...state, skills: SKILLS_UNREADABLE } : state;
}

/** The state when the version checks start again: every provider is `checking`, and the MCP and skills results are left alone. */
export function restartVersions(state: ProbeState): ProbeState {
  const next: MutableState = {};
  if (state.mcp !== undefined) next.mcp = state.mcp;
  if (state.skills !== undefined) next.skills = state.skills;
  return next;
}

/** The state when the MCP read starts again: the block is `checking`, and the providers and the skills result are left alone. */
export function restartMcp(state: ProbeState): ProbeState {
  return without(state, "mcp");
}

/** The state when the Skills listing starts again: the area is `checking`, and the providers and the MCP result are left alone. */
export function restartSkills(state: ProbeState): ProbeState {
  return without(state, "skills");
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
    const probe = state[provider] ?? {};
    return { provider, installed: installedText(probe), version: versionText(probe), sessions: own.length, ...(newest !== undefined ? { lastUsed: newest.iso } : {}) };
  });
}
