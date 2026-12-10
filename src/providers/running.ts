import type { Provider } from "../catalog/catalog.js";
import { within } from "../process/within.js";

/** What a running session is doing, as its CLI reports it. Only these three words are ever kept. */
export const RUNNING_STATUSES = ["idle", "busy", "waiting"] as const;
export type RunningStatus = (typeof RUNNING_STATUSES)[number];

/**
 * One session that runs right now. Built from scratch by a provider's reader and kept in memory only: never stored, logged, or shown
 * beyond the status word. `pid` is what Enter on a running session uses to find its terminal (`launch/locate.ts`); nothing shows it.
 */
export interface RunningSession {
  provider: Provider;
  nativeId: string;
  pid: number;
  status: RunningStatus;
}

/** Asks which sessions run right now. Never rejects: anything that goes wrong is an empty list. After `signal` is aborted the value is not used. */
export type RunningRead = (signal: AbortSignal) => Promise<RunningSession[]>;

/** The most the setup read before a running read may take, in milliseconds. A slower one allows nothing. */
export const RUNNING_GATE_TIMEOUT_MS = 2000;

/** What a running read needs: the gate, the program, and the reader. */
export interface RunningReadDeps {
  /** True when the saved setup allows the read (`allows(setup, "running", provider)`), read from the config at the start of every read. A throw means no. */
  allowed: () => Promise<boolean>;
  /** The absolute path of the program, found on PATH without starting anything, or undefined. */
  program: () => Promise<string | undefined>;
  /** Starts the program once and returns what it reported. Never rejects. `signal` stops it. */
  read: (program: string, signal: AbortSignal) => Promise<RunningSession[]>;
  /** The most the setup read may take, in milliseconds (default `RUNNING_GATE_TIMEOUT_MS`; tests pass a small one). */
  gateTimeoutMs?: number;
}

/**
 * The running read of the terminal UI: the gate first (a setup that cannot be read in time allows nothing), then the program, then the read.
 * The signal is checked after each step, so nothing starts once the read was aborted. Every failure is an empty list, never an error text.
 */
export function createRunningRead(deps: RunningReadDeps): RunningRead {
  return async (signal) => {
    try {
      if (signal.aborted) return [];
      const allowed = await within(deps.allowed, deps.gateTimeoutMs ?? RUNNING_GATE_TIMEOUT_MS);
      if (signal.aborted || allowed !== true) return [];
      const program = await deps.program();
      if (signal.aborted || program === undefined) return [];
      return await deps.read(program, signal);
    } catch {
      return []; // The reason is dropped: it can quote the path.
    }
  };
}
