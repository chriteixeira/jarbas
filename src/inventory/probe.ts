import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { within } from "../process/within.js";
import { findCli, resolveInstallMethod } from "../providers/cli-detect.js";
import type { RealPath } from "../providers/cli-detect.js";
import type { InstallMethod } from "../providers/install-method.js";
import type { SessionLister } from "../providers/types.js";

/**
 * The most one inventory read may take, in milliseconds: the setup read, the MCP files, and the skill listing, each. A read that stalls (a
 * network mount, a file that has to be fetched first) allows nothing or is unreadable, so a step never holds the run, and with
 * it every later run and every terminal handoff, for good.
 */
export const READ_TIMEOUT_MS = 2000;

/** What the version check came to. `none` is a provider that is not installed. */
export type VersionResult =
  | { state: "version"; version: string }
  | { state: "unknown" }
  | { state: "not-checked" }
  | { state: "none" };

/**
 * One finished step of the version probe: whether the program was found (with how it was installed, a fixed label, when it was), or what its
 * version check came to. Never a path.
 */
export type VersionUpdate =
  | { provider: Provider; installed: boolean; method?: InstallMethod }
  | { provider: Provider; version: VersionResult };

/**
 * Starts the checks and reports each result as it arrives. The promise resolves when the run is done and should never reject (the runner
 * is the net if it does). Aborting `signal` cancels the run: nothing new is started, a live check is stopped, and the promise resolves once they have ended.
 */
export type Probe<U> = (onUpdate: (update: U) => void, signal: AbortSignal) => Promise<void>;

/** The version checks: a probe that reports each provider's steps. */
export type VersionProbe = Probe<VersionUpdate>;

/** What an area's read came to: `not-checked` is no CLI being allowed (the feature or every CLI is unchecked in the setup), nothing was read; `read` carries what the read held. */
export type AreaResult<R> = { state: "not-checked" } | ({ state: "read" } & R);

/**
 * An area's read, run when the area opens: its one result. It never rejects (every step is bounded, and the runner repairs the state if it does).
 * After `signal` is aborted the value is not used: the runner drops it. `only` narrows the read to one CLI (an agent's overview): every other CLI is
 * then treated as not allowed and is not touched.
 */
export type AreaRead<T> = (signal: AbortSignal, only?: Provider) => Promise<T>;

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
  /** The most a config read may take, in milliseconds (default `READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
  /** Resolves a found program's links for its install method (default `fs.realpath`). Nothing is started. Tests pass a fake. */
  realpath?: RealPath;
}

/** What an area's read needs (the MCP servers, the skills): the same four things for both. */
export interface AreaDeps<R> {
  /** The providers the area may read (the CLI and the area's feature are both checked in the saved setup), read from the config at the start of every read. A throw means none. */
  allowed: () => Promise<ReadonlySet<Provider>>;
  /** Reads the files of `allowed` and returns what they held. Called only when at least one provider is allowed. Never rejects. `signal` stops a walk when the read ends or times out; a reader with no walk ignores it. */
  read: (allowed: ReadonlySet<Provider>, signal: AbortSignal) => Promise<R>;
  /** What the area shows when the read failed or ran out of time. It gets the providers that were allowed, so a CLI that was never touched can stay `off`. */
  failed: (allowed: ReadonlySet<Provider>) => R;
  /** The most the setup read and the read itself may each take, in milliseconds (default `READ_TIMEOUT_MS`; tests pass a small one). */
  readTimeoutMs?: number;
}

type Emit = (update: VersionUpdate) => void;

/**
 * One provider, in order: detect (no process) and, when found, how it was installed (its links resolved, no process, only the label kept; for every
 * found CLI, checked or not), then the version check, which starts the program only
 * when it was found and its CLI is checked in the saved setup. Always ends with a `version` update, so a cell
 * never stays on `checking`, unless the run was aborted: it then ends without reporting more and starts nothing.
 * The signal is checked after detection and after the setup is read, the two places where time passes before a start.
 */
async function probeProvider(deps: VersionDeps, provider: Provider, allowed: Promise<ReadonlySet<Provider>>, emit: Emit, signal: AbortSignal): Promise<void> {
  const lister = deps.listers.find((candidate) => candidate.provider === provider);
  const program = await findCli(lister, deps.detectTimeoutMs);
  if (signal.aborted) return; // The user left: nothing is reported and nothing is started.
  if (program === undefined) {
    emit({ provider, installed: false });
    emit({ provider, version: { state: "none" } });
    return;
  }
  const method = await resolveInstallMethod(provider, program, deps.detectTimeoutMs, deps.realpath);
  if (signal.aborted) return;
  emit({ provider, installed: true, method });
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
  return within(() => Promise.race([task(), whenAborted(signal)]), deps.readTimeoutMs ?? READ_TIMEOUT_MS);
}

/**
 * The version checks, run when Home is first shown and again on `r`: the three providers in parallel. Nothing is stored, logged, or written;
 * the results go only to `onUpdate`, and the program path never leaves this function. It never reads a config file for the MCP servers and never lists a skill folder.
 */
export function createVersionProbe(deps: VersionDeps): VersionProbe {
  return async (onUpdate, signal) => {
    if (signal.aborted) return;
    const allowed = bounded(deps, signal, deps.allowed).then((set): ReadonlySet<Provider> => set ?? new Set());
    await Promise.all(providerSchema.options.map((provider) => probeProvider(deps, provider, allowed, onUpdate, signal).catch(() => undefined))); // One provider that throws must not end the wait for the others: their children are still alive.
  };
}

/**
 * An area's read, the one pipeline of the MCP servers and the Skills areas: asks which providers may be read first and reads nothing when there is none
 * (`not-checked`), then reads those. Both steps are bounded (`READ_TIMEOUT_MS`): a setup that cannot be read in time allows nothing, and a read that fails or
 * cannot finish in time is `deps.failed(allowed)`. The reader gets a signal of its own, aborted when the step ends however it ends (done, timed out, or the run
 * aborted), so a walk nobody waits for any more reads nothing more. The run's `signal` is checked before and after each step, so nothing is read once the run was aborted and `failed` is not asked for an aborted run (its value is dropped by the runner anyway).
 * With `only` it reads that CLI alone, and only when the setup allows it. It starts no program and never runs on Home.
 */
export function createAreaRead<R>(deps: AreaDeps<R>): AreaRead<AreaResult<R>> {
  return async (signal, only) => {
    if (signal.aborted) return { state: "not-checked" };
    const granted = await bounded(deps, signal, deps.allowed);
    const allowed = only === undefined || granted === undefined ? granted : new Set([...granted].filter((provider) => provider === only));
    if (signal.aborted || allowed === undefined || allowed.size === 0) return { state: "not-checked" };
    const walk = new AbortController();
    const read = await bounded(deps, signal, () => deps.read(allowed, walk.signal)).finally(() => { walk.abort(); });
    if (signal.aborted) return { state: "not-checked" };
    return { state: "read", ...(read ?? deps.failed(allowed)) };
  };
}
