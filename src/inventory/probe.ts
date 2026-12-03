import type { Provider } from "../catalog/catalog.js";
import { findCli } from "../launch/open.js";
import { within } from "../process/within.js";
import type { SessionLister } from "../providers/types.js";
import { MCP_UNREADABLE } from "./mcp-read.js";
import type { McpRead, McpResult } from "./mcp-read.js";
import { skillsFailed } from "./skills-read.js";
import type { SkillsRead, SkillsResult } from "./skills-read.js";

/** The providers of the inventory, in the order of its rows. */
export const INVENTORY_PROVIDERS: readonly Provider[] = ["claude-code", "codex", "opencode"];

/**
 * The most one read of the config may take, in milliseconds: the setup read and the MCP files each. A read that stalls (a
 * network mount, a file that has to be fetched first) allows nothing or is unreadable, so a step never holds the run, and with
 * it every later run and every terminal handoff, for good.
 */
export const MCP_READ_TIMEOUT_MS = 2000;

/** What the version check came to. `none` is a provider that is not installed. */
export type VersionResult =
  | { state: "version"; version: string }
  | { state: "unknown" }
  | { state: "not-checked" }
  | { state: "none" };

/** One finished step of the probe: whether the program was found, what its version check came to, what the MCP config files held, or what the skill folders held. */
export type ProbeUpdate =
  | { provider: Provider; installed: boolean }
  | { provider: Provider; version: VersionResult }
  | { mcp: McpResult }
  | { skills: SkillsResult };

/**
 * Starts the checks and reports each result as it arrives. The promise resolves when every provider is done and never rejects.
 * Aborting `signal` cancels the run: nothing new is started, a live check is stopped, and the promise resolves once they have ended.
 */
export type InventoryProbe = (onUpdate: (update: ProbeUpdate) => void, signal: AbortSignal) => Promise<void>;

/** What the version checks need. */
export interface VersionDeps {
  /** The provider listers, for their `detect()`. A provider without one counts as not found. */
  listers: SessionLister[];
  /** The most one detection may take, in milliseconds. A timeout counts as not found. */
  detectTimeoutMs: number;
  /** The providers whose version check is allowed (the CLI is checked in the saved setup), read from the config at the start of every probe. A throw means none. */
  allowed: () => Promise<ReadonlySet<Provider>>;
  /** Runs `<absolute path> --version` and returns the parsed version, or undefined. Never rejects. `signal` stops it. */
  checkVersion: (command: string, signal: AbortSignal) => Promise<string | undefined>;
  /** The most a config read may take, in milliseconds (default `MCP_READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

/** What the MCP servers read needs. */
export interface McpDeps {
  /** The providers whose MCP config file may be read (the CLI and Read MCP servers are both checked in the saved setup), read from the config at the start of every probe. A throw means none. */
  allowed: () => Promise<ReadonlySet<Provider>>;
  /** Reads the config files of `allowed` and returns their servers. Called only when at least one provider is allowed. Never rejects. */
  readMcp: (allowed: ReadonlySet<Provider>) => Promise<McpRead>;
  /** The most a config read may take, in milliseconds (default `MCP_READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

/** What the Skills area's folder listing needs. */
export interface SkillsDeps {
  /** The providers whose skill folders may be listed (the CLI and Read skills are both checked in the saved setup), read from the config at the start of every probe. A throw means none. */
  allowed: () => Promise<ReadonlySet<Provider>>;
  /** Lists the skill folders of `allowed` and returns their skills. Called only when at least one provider is allowed. Never rejects. `signal` stops the walk when the run ends or times out. */
  readSkills: (allowed: ReadonlySet<Provider>, signal: AbortSignal) => Promise<SkillsRead>;
  /** The most the setup read and the listing may each take, in milliseconds (default `MCP_READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

type Emit = (update: ProbeUpdate) => void;

/**
 * One provider, in order: detect (no process), then the version check, which starts the program only
 * when it was found and its CLI is checked in the saved setup. Always ends with a `version` update, so a cell
 * never stays on `checking`, unless the run was aborted: it then ends without reporting more and starts nothing.
 * The signal is checked after detection and after the setup is read, the two places where time passes before a start.
 */
async function probeProvider(deps: VersionDeps, provider: Provider, allowed: Promise<ReadonlySet<Provider>>, emit: Emit, signal: AbortSignal): Promise<void> {
  const lister = deps.listers.find((candidate) => candidate.provider === provider);
  const program = await findCli(lister, deps.detectTimeoutMs);
  if (signal.aborted) return; // The user left: nothing is reported and nothing is started.
  emit({ provider, installed: program !== undefined });
  if (program === undefined) { emit({ provider, version: { state: "none" } }); return; }
  const checked = (await allowed).has(provider);
  if (signal.aborted) return;
  if (!checked) { emit({ provider, version: { state: "not-checked" } }); return; }
  let version: string | undefined;
  try {
    version = await deps.checkVersion(program, signal);
  } catch {
    version = undefined; // The reason is dropped: it can quote the path.
  }
  if (signal.aborted) return;
  emit({ provider, version: version === undefined ? { state: "unknown" } : { state: "version", version } });
}

/** Resolves, never rejecting, when `signal` is aborted: it lets a step that is stuck end at once when the user leaves. */
function whenAborted(signal: AbortSignal): Promise<undefined> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve(undefined);
    else signal.addEventListener("abort", () => { resolve(undefined); }, { once: true });
  });
}

/**
 * A step that reads the config or its files, bounded: its value, or undefined when it failed, took longer than the deadline, or the
 * run was aborted while it waited. Never rejects, so a stalled read cannot hold the run.
 */
function bounded<T>(deps: { readTimeoutMs?: number }, signal: AbortSignal, task: () => Promise<T>): Promise<T | undefined> {
  return within(() => Promise.race([task(), whenAborted(signal)]), deps.readTimeoutMs ?? MCP_READ_TIMEOUT_MS);
}

/**
 * The MCP block: asks which providers may be read first and opens no file when there is none (`not-checked`), then reads the
 * files of those. Both steps are bounded (`MCP_READ_TIMEOUT_MS`): a setup that cannot be read in time allows nothing, and
 * files that cannot be read in time are `unreadable`. Always ends with one `mcp` update, so the block never stays on `checking`,
 * unless the run was aborted: it then reports nothing and ends at once. The signal is checked after each step.
 */
async function probeMcp(deps: McpDeps, emit: Emit, signal: AbortSignal): Promise<void> {
  const allowed = await bounded(deps, signal, deps.allowed);
  if (signal.aborted) return;
  if (allowed === undefined || allowed.size === 0) { emit({ mcp: { state: "not-checked" } }); return; }
  const read = await bounded(deps, signal, () => deps.readMcp(allowed));
  if (signal.aborted) return;
  emit({ mcp: read === undefined ? MCP_UNREADABLE : { state: "read", ...read } });
}

/**
 * The Skills area: asks which providers may be listed first and lists nothing when there is none (`not-checked`), then lists the folders of
 * those. Both steps are bounded like the MCP read: a setup that cannot be read in time allows nothing, and folders that cannot be listed in time
 * are `unreadable` for the CLIs that were allowed (the others stay `off`). The walk gets its own signal, aborted when the step ends however it ends (done, timed out, or the run aborted), so a walk
 * nobody waits for any more lists nothing more. Always ends with one `skills` update, unless the run was aborted: it then reports nothing.
 */
async function probeSkills(deps: SkillsDeps, emit: Emit, signal: AbortSignal): Promise<void> {
  const allowed = await bounded(deps, signal, deps.allowed);
  if (signal.aborted) return;
  if (allowed === undefined || allowed.size === 0) { emit({ skills: { state: "not-checked" } }); return; }
  const walk = new AbortController();
  const read = await bounded(deps, signal, () => deps.readSkills(allowed, walk.signal)).finally(() => { walk.abort(); });
  if (signal.aborted) return;
  emit({ skills: read === undefined ? skillsFailed(allowed) : { state: "read", ...read } });
}

/**
 * The version checks, run when Home is first shown and again on `r`: the three providers in parallel. Nothing is stored, logged, or written;
 * the results go only to `onUpdate`, and the program path never leaves this function. It never reads a config file for the MCP servers and never lists a skill folder.
 */
export function createVersionProbe(deps: VersionDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    const allowed = bounded(deps, signal, deps.allowed).then((set): ReadonlySet<Provider> => set ?? new Set());
    await Promise.all(INVENTORY_PROVIDERS.map((provider) => probeProvider(deps, provider, allowed, onUpdate, signal).catch(() => undefined)));
  };
}

/** The MCP servers read, run when the MCP servers area opens. It starts no program and never runs on Home. */
export function createMcpProbe(deps: McpDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    await probeMcp(deps, onUpdate, signal).catch(() => undefined);
  };
}

/** The Skills area's folder listing, run when the area opens. It starts no program and never runs on Home. */
export function createSkillsProbe(deps: SkillsDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    await probeSkills(deps, onUpdate, signal).catch(() => undefined);
  };
}
