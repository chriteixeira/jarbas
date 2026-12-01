import fs from "node:fs/promises";
import { constants as osConstants } from "node:os";
import path from "node:path";
import type { CatalogEntry, Provider } from "../catalog/catalog.js";
import { ProviderUnsupportedError } from "../providers/types.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { CLI_NAMES, REFUSALS, resumeCommand } from "./command.js";
import type { ResumeCommand } from "./command.js";
import type { ChildOutcome } from "./spawn.js";

/** One detection may take this long. A slower one counts as not found, as before `list`. */
export const DETECT_TIMEOUT_MS = 2000;
/** The provider's check that a session still exists may take this long. A slower one counts as unknown and the open goes on. */
export const EXISTS_TIMEOUT_MS = 2000;
/**
 * How long the no-op signal handlers stay after the child exits. A Ctrl+C (or Ctrl+\) that reached
 * Mirante while `spawnSync` blocked the event loop is dispatched only afterwards, and must still
 * find the handler.
 */
const SIGINT_SETTLE_MS = 50;

/**
 * Hands the terminal to `run` and takes it back afterwards. In the TUI this is Ink's `suspendTerminal`.
 */
export type Handoff = (run: () => Promise<void>) => Promise<void>;

/** Opens one session in its native CLI and resolves with one fixed-format status line. Never throws. */
export type OpenSession = (entry: CatalogEntry, handoff: Handoff) => Promise<string>;

/** A command that passed every check, with the fixed program name to name it in texts. Nothing is started yet. */
export interface LaunchRequest {
  command: ResumeCommand;
  /** `claude`, `codex`, or `opencode`. Fixed text, safe to show. */
  program: string;
}

/** The result of the checks that come before opening: what to run, or the fixed refusal text. */
export type Prepared = LaunchRequest | { refusal: string };

/** Runs every check that can refuse, without handing over the terminal or starting anything. Never throws. */
export type PrepareOpen = (entry: CatalogEntry) => Promise<Prepared>;

/** The terminal signals that reach the whole process group while the child runs. */
export const GUARDED_SIGNALS = ["SIGINT", "SIGQUIT"] as const;
export type GuardedSignal = (typeof GUARDED_SIGNALS)[number];

/** The part of `process` used for the signal guard. */
export interface SignalTarget {
  on(event: GuardedSignal, listener: () => void): unknown;
  off(event: GuardedSignal, listener: () => void): unknown;
}

export interface LauncherDeps {
  /** Provider listers. Their `detect()` finds the CLI; a provider without a lister counts as not found. */
  listers: SessionLister[];
  /** Starts the child and blocks until it exits. Defaults to `spawnNative` in the CLI; tests inject a fake. */
  spawn: (command: ResumeCommand) => ChildOutcome;
  /** True when the path is an existing directory (default: checks the real file system). */
  isDirectory?: (directory: string) => Promise<boolean>;
  /** Where the no-op SIGINT and SIGQUIT handlers are installed (default: `process`). */
  signals?: SignalTarget;
  detectTimeoutMs?: number;
  /** How long the provider's `exists` check may take before the result counts as unknown (default `EXISTS_TIMEOUT_MS`). */
  existsTimeoutMs?: number;
  settleMs?: number;
}

export const OPEN_TEXTS = {
  notFound: (program: string): string => `Cannot open: ${program} was not found on PATH.`,
  noDirectory: "Cannot open: the project directory no longer exists or is not a directory.",
  handoffFailed: "Cannot open: the terminal could not be handed over.",
  /** Per provider, in the same style. Fixed text with no ID and no path. */
  sessionGone: {
    "claude-code": "Cannot open: this session no longer exists in Claude Code.",
    codex: "Cannot open: this session no longer exists in Codex.",
    opencode: "Cannot open: this session no longer exists in OpenCode.",
  } satisfies Record<Provider, string>,
  /**
   * Per provider: the program is installed but definitely not usable (the provider's check threw
   * `ProviderUnsupportedError`). Only OpenCode can say so today. Fixed text, no ID, no path.
   */
  unsupported: {
    "claude-code": "Cannot open: this version of Claude Code is not supported.",
    codex: "Cannot open: this version of Codex is not supported.",
    opencode: "Cannot open: OpenCode 2.0 or newer is needed.",
  } satisfies Record<Provider, string>,
} as const;

/** True when `directory` is an existing directory (after following links). Never throws. */
export async function isExistingDirectory(directory: string): Promise<boolean> {
  try {
    return (await fs.stat(directory)).isDirectory();
  } catch {
    return false;
  }
}

/** Runs one detection under a timeout. A throw or a timeout counts as not found. */
export async function detectWithTimeout(detect: () => Promise<CliDetection>, timeoutMs: number): Promise<CliDetection> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<CliDetection>((resolve) => { timer = setTimeout(() => { resolve({ cli: "not-found" }); }, timeoutMs); });
  try {
    return await Promise.race([Promise.resolve().then(detect), timeout]);
  } catch {
    return { cli: "not-found" };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one existence check under a timeout. Resolves with the answer only when the provider gave one in time; a throw or a timeout is undefined (unknown). */
export async function existsWithTimeout<T = boolean>(check: () => Promise<T>, timeoutMs: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => { resolve(undefined); }, timeoutMs); });
  try {
    return await Promise.race([Promise.resolve().then(check), timeout]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** What the provider's existence check allows: go on, refuse because the session is gone, or refuse because the program is not usable. */
type Verdict = "go-on" | "gone" | "unsupported";

/** The check's answer, with the one typed refusal kept apart from every other throw. */
async function askExists(check: () => Promise<boolean>): Promise<boolean | "unsupported"> {
  try {
    return await check();
  } catch (error) {
    if (error instanceof ProviderUnsupportedError) return "unsupported";
    throw error; // Any other throw is unknown.
  }
}

/**
 * "gone" only when the provider can check and definitely says the session is gone, and "unsupported"
 * only when its check threw `ProviderUnsupportedError` (the program is definitely not usable). A provider
 * without `exists`, any other throw, a timeout, or any answer but `false` is unknown, and the open goes on.
 */
async function verdictOf(lister: SessionLister | undefined, entry: CatalogEntry, timeoutMs: number): Promise<Verdict> {
  const check = lister?.exists?.bind(lister);
  if (check === undefined) return "go-on";
  const answer = await existsWithTimeout(() => askExists(() => check(entry.nativeSessionId, entry.projectPath)), timeoutMs);
  if (answer === "unsupported") return "unsupported";
  return answer === false ? "gone" : "go-on";
}

/** The absolute path of the provider's CLI, or undefined. A throw, a timeout, or a non-absolute path counts as not found. */
export async function findCli(lister: SessionLister | undefined, timeoutMs: number): Promise<string | undefined> {
  if (!lister) return undefined;
  const detection = await detectWithTimeout(() => lister.detect(), timeoutMs);
  return detection.cli === "found" && detection.path !== undefined && path.isAbsolute(detection.path) ? detection.path : undefined;
}

/** The one line shown after the child ends: the exit code or the signal, nothing else. */
export function describeOutcome(program: string, outcome: ChildOutcome): string {
  if (outcome.failed) return `${program} could not be started.`;
  if (outcome.signal !== null) return `${program} ended by signal ${outcome.signal}.`;
  return `${program} exited with code ${String(outcome.status)}.`;
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs the child with no-op SIGINT and SIGQUIT handlers in place. Ctrl+C and Ctrl+\ while the child
 * runs reach the whole process group, and without the handlers Mirante would die with the child's
 * signal (SIGQUIT would also dump core).
 */
export async function runGuarded(command: ResumeCommand, deps: LauncherDeps): Promise<ChildOutcome> {
  const signals = deps.signals ?? process;
  const ignore = (): void => undefined;
  for (const signal of GUARDED_SIGNALS) signals.on(signal, ignore);
  try {
    return deps.spawn(command);
  } catch {
    // The reason is dropped: it can quote the path.
    return { status: null, signal: null, failed: true };
  } finally {
    await delay(deps.settleMs ?? SIGINT_SETTLE_MS);
    for (const signal of GUARDED_SIGNALS) signals.off(signal, ignore);
  }
}

/** Every check that can refuse runs here, before the terminal is handed over. */
async function prepare(entry: CatalogEntry, deps: LauncherDeps): Promise<Prepared> {
  const program = CLI_NAMES[entry.provider];
  if (entry.missing) return { refusal: REFUSALS.missing };
  const lister = deps.listers.find((candidate) => candidate.provider === entry.provider);
  const cliPath = await findCli(lister, deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
  if (cliPath === undefined) return { refusal: OPEN_TEXTS.notFound(program) };
  if (!(await (deps.isDirectory ?? isExistingDirectory)(entry.projectPath))) return { refusal: OPEN_TEXTS.noDirectory };
  let command: ResumeCommand;
  try {
    command = resumeCommand(entry, cliPath);
  } catch (error) {
    // resumeCommand throws only fixed REFUSALS texts.
    return { refusal: error instanceof Error ? error.message : REFUSALS.invalidId };
  }
  // Last, after the cheap local checks and with a valid ID: the one check that asks the provider.
  const verdict = await verdictOf(lister, entry, deps.existsTimeoutMs ?? EXISTS_TIMEOUT_MS);
  if (verdict === "gone") return { refusal: OPEN_TEXTS.sessionGone[entry.provider] };
  if (verdict === "unsupported") return { refusal: OPEN_TEXTS.unsupported[entry.provider] };
  return { command, program };
}

/**
 * The checks of the opener alone, for opening in a way that leaves the TUI first: the same refusals
 * with the same fixed texts, and nothing is started. The CLI path stays inside the command, never shown.
 */
export function createPreparer(deps: LauncherDeps): PrepareOpen {
  return (entry) => prepare(entry, deps);
}

/** True when `value` is what `createPreparer` returns for an allowed open. */
export function isLaunchRequest(value: unknown): value is LaunchRequest {
  if (typeof value !== "object" || value === null || !("command" in value) || !("program" in value)) return false;
  const { command, program } = value;
  if (typeof program !== "string" || typeof command !== "object" || command === null) return false;
  return "command" in command && typeof command.command === "string"
    && "cwd" in command && typeof command.cwd === "string"
    && "args" in command && Array.isArray(command.args) && command.args.every((arg) => typeof arg === "string");
}

/**
 * The exit code a child's end stands for: its own code, 128 plus the signal number when a signal
 * ended it (the shell's rule), and 1 when it could not be started.
 */
export function exitCodeFor(outcome: ChildOutcome): number {
  if (outcome.failed) return 1;
  if (outcome.signal !== null) return 128 + osConstants.signals[outcome.signal];
  return outcome.status ?? 1;
}

/**
 * Builds the opener the TUI uses. It refuses with a fixed message when the entry is marked missing,
 * the CLI is not found, the project directory is gone, or the provider says the session no longer exists; otherwise it hands the terminal to the
 * native CLI and reports how it ended. The CLI path is used for spawning only, never shown.
 */
export function createOpener(deps: LauncherDeps): OpenSession {
  return async (entry, handoff) => {
    const prepared = await prepare(entry, deps);
    if ("refusal" in prepared) return prepared.refusal;
    let outcome: ChildOutcome | undefined;
    try {
      await handoff(async () => { outcome = await runGuarded(prepared.command, deps); });
    } catch {
      return OPEN_TEXTS.handoffFailed;
    }
    return outcome ? describeOutcome(CLI_NAMES[entry.provider], outcome) : OPEN_TEXTS.handoffFailed;
  };
}
