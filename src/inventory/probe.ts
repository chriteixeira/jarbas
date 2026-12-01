import type { Provider } from "../catalog/catalog.js";
import { findCli } from "../launch/open.js";
import type { SessionLister } from "../providers/types.js";

/** The providers of the inventory, in the order of its rows. */
export const INVENTORY_PROVIDERS: readonly Provider[] = ["claude-code", "codex", "opencode"];

/** What the version check came to. `none` is a provider that is not installed. */
export type VersionResult =
  | { state: "version"; version: string }
  | { state: "unknown" }
  | { state: "not-checked" }
  | { state: "none" };

/** One finished step of the probe: whether the program was found, or what its version check came to. */
export type ProbeUpdate =
  | { provider: Provider; installed: boolean }
  | { provider: Provider; version: VersionResult };

/**
 * Starts the checks and reports each result as it arrives. The promise resolves when every provider is done and never rejects.
 * Aborting `signal` cancels the run: nothing new is started, a live check is stopped, and the promise resolves once they have ended.
 */
export type InventoryProbe = (onUpdate: (update: ProbeUpdate) => void, signal: AbortSignal) => Promise<void>;

export interface InventoryDeps {
  /** The provider listers, for their `detect()`. A provider without one counts as not found. */
  listers: SessionLister[];
  /** The most one detection may take, in milliseconds. A timeout counts as not found. */
  detectTimeoutMs: number;
  /** The providers whose discovery consent is granted, read from the config at the start of every probe. A throw means none. */
  granted: () => Promise<ReadonlySet<Provider>>;
  /** Runs `<absolute path> --version` and returns the parsed version, or undefined. Never rejects. `signal` stops it. */
  checkVersion: (command: string, signal: AbortSignal) => Promise<string | undefined>;
}

type Emit = (update: ProbeUpdate) => void;

/**
 * One provider, in order: detect (no process), then the version check, which starts the program only
 * when it was found and its discovery consent is granted. Always ends with a `version` update, so a cell
 * never stays on `checking`, unless the run was aborted: it then ends without reporting more and starts nothing.
 * The signal is checked after detection and after the consent is read, the two places where time passes before a start.
 */
async function probeProvider(deps: InventoryDeps, provider: Provider, granted: Promise<ReadonlySet<Provider>>, emit: Emit, signal: AbortSignal): Promise<void> {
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

/**
 * The inventory's checks. The three providers run in parallel. Nothing is stored, logged, or written;
 * the results go only to `onUpdate`, and the program path never leaves this function.
 */
export function createInventoryProbe(deps: InventoryDeps): InventoryProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    const granted = Promise.resolve().then(deps.granted).catch((): ReadonlySet<Provider> => new Set());
    await Promise.all(INVENTORY_PROVIDERS.map((provider) => probeProvider(deps, provider, granted, onUpdate, signal).catch(() => undefined)));
  };
}
