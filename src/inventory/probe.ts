import type { Provider } from "../catalog/catalog.js";
import { findCli } from "../launch/open.js";
import { within } from "../process/within.js";
import type { SessionLister } from "../providers/types.js";
import { MCP_UNREADABLE } from "./mcp-read.js";
import type { McpRead, McpResult } from "./mcp-read.js";

/** The providers of the inventory, in the order of its rows. */
export const INVENTORY_PROVIDERS: readonly Provider[] = ["claude-code", "codex", "opencode"];

/**
 * The most one read of the config may take, in milliseconds: the consent read and the MCP files each. A read that stalls (a
 * network mount, a file that has to be fetched first) counts as no consent or as unreadable, so a step never holds the run, and with
 * it every later run and every terminal handoff, for good.
 */
export const MCP_READ_TIMEOUT_MS = 2000;

/** What the version check came to. `none` is a provider that is not installed. */
export type VersionResult =
  | { state: "version"; version: string }
  | { state: "unknown" }
  | { state: "not-checked" }
  | { state: "none" };

/** One finished step of the probe: whether the program was found, what its version check came to, or what the MCP config files held. */
export type ProbeUpdate =
  | { provider: Provider; installed: boolean }
  | { provider: Provider; version: VersionResult }
  | { mcp: McpResult };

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
  /** The providers whose discovery consent is granted, read from the config at the start of every probe. A throw means none. */
  granted: () => Promise<ReadonlySet<Provider>>;
  /** Runs `<absolute path> --version` and returns the parsed version, or undefined. Never rejects. `signal` stops it. */
  checkVersion: (command: string, signal: AbortSignal) => Promise<string | undefined>;
  /** The most a config read may take, in milliseconds (default `MCP_READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

/** What the MCP servers read needs. */
export interface McpDeps {
  /** Whether the inventory consent (to read the MCP config files) is granted, read from the config at the start of every probe. A throw means no. */
  mcpAllowed: () => Promise<boolean>;
  /** Reads the two config files and returns their servers. Called only after `mcpAllowed` said yes. Never rejects. */
  readMcp: () => Promise<McpRead>;
  /** The most a config read may take, in milliseconds (default `MCP_READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

type Emit = (update: ProbeUpdate) => void;

/**
 * One provider, in order: detect (no process), then the version check, which starts the program only
 * when it was found and its discovery consent is granted. Always ends with a `version` update, so a cell
 * never stays on `checking`, unless the run was aborted: it then ends without reporting more and starts nothing.
 * The signal is checked after detection and after the consent is read, the two places where time passes before a start.
 */
async function probeProvider(deps: VersionDeps, provider: Provider, granted: Promise<ReadonlySet<Provider>>, emit: Emit, signal: AbortSignal): Promise<void> {
  const lister = deps.listers.find((candidate) => candidate.provider === provider);
  const program = await findCli(lister, deps.detectTimeoutMs);
  if (signal.aborted) return; // The user left: nothing is reported and nothing is started.
  emit({ provider, installed: program !== undefined });
  if (program === undefined) { emit({ provider, version: { state: "none" } }); return; }
  const allowed = (await granted).has(provider);
  if (signal.aborted) return;
  if (!allowed) { emit({ provider, version: { state: "not-checked" } }); return; }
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
 * The MCP block: asks for the inventory consent first and opens no file without it (`not-checked`), then reads the
 * two config files. Both steps are bounded (`MCP_READ_TIMEOUT_MS`): a consent that cannot be read in time counts as no consent, and
 * files that cannot be read in time are `unreadable`. Always ends with one `mcp` update, so the block never stays on `checking`,
 * unless the run was aborted: it then reports nothing and ends at once. The signal is checked after each step.
 */
async function probeMcp(deps: McpDeps, emit: Emit, signal: AbortSignal): Promise<void> {
  const allowed = await bounded(deps, signal, deps.mcpAllowed);
  if (signal.aborted) return;
  if (allowed !== true) { emit({ mcp: { state: "not-checked" } }); return; }
  const read = await bounded(deps, signal, deps.readMcp);
  if (signal.aborted) return;
  emit({ mcp: read === undefined ? MCP_UNREADABLE : { state: "read", ...read } });
}

/**
 * The version checks, run when Home is first shown and again on `r`: the three providers in parallel. Nothing is stored, logged, or written;
 * the results go only to `onUpdate`, and the program path never leaves this function. It never reads a config file for the MCP servers.
 */
export function createVersionProbe(deps: VersionDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    const granted = bounded(deps, signal, deps.granted).then((set): ReadonlySet<Provider> => set ?? new Set());
    await Promise.all(INVENTORY_PROVIDERS.map((provider) => probeProvider(deps, provider, granted, onUpdate, signal).catch(() => undefined)));
  };
}

/** The MCP servers read, run when the MCP servers area opens. It starts no program and never runs on Home. */
export function createMcpProbe(deps: McpDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    await probeMcp(deps, onUpdate, signal).catch(() => undefined);
  };
}
