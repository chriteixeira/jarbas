import { within } from "../process/within.js";
import { PROBE_STOP_WAIT_MS } from "./check.js";
import type { AreaRead, Probe } from "./probe.js";

/** The lifecycle of the checks behind Home and the areas that read on open: one run alive at a time, cancelled by an abort signal, stopped within a bounded wait. */
export interface ProbeRunner {
  /**
   * Starts a run behind the one in flight, which is aborted first: at most one run is ever alive (three live children, a
   * bounded number of process listeners), and a run that was aborted before its turn starts nothing. `onUpdate` and
   * `onFailure` are called only while the run has not been aborted, so nothing of a run that was cancelled reaches the
   * screen. A probe that throws or rejects (it should not) leaves no unhandled rejection and calls `onFailure` once. The version checks report
   * `VersionUpdate`s; the account reads report one update per CLI.
   */
  start<U>(probe: Probe<U>, onUpdate: (update: U) => void, onFailure: () => void): void;
  /** The same for an area's read, which has one result: `onResult` gets it, only while the run has not been aborted. A read that rejects (it should not) calls `onFailure` once. */
  startRead<T>(read: AreaRead<T>, onResult: (result: T) => void, onFailure: () => void): void;
  /** Aborts the run in flight, if any. Safe to call twice. */
  abort(): void;
  /**
   * Aborts and waits, for at most `stopWaitMs`, until the runs have ended. Called before the terminal is handed over or
   * Jarbas exits with a command: no `--version` child started by Jarbas may be alive then. It never rejects.
   */
  stop(): Promise<void>;
}

export function createProbeRunner(stopWaitMs: number = PROBE_STOP_WAIT_MS): ProbeRunner {
  let controller: AbortController | undefined;
  // The end of the last run. A run never rejects (it has a catch), so waiting for it is only ever bounded by time.
  let ended: Promise<void> = Promise.resolve();
  const abort = (): void => {
    controller?.abort();
    controller = undefined;
  };
  function begin<U>(probe: Probe<U>, onUpdate: (update: U) => void, onFailure: () => void): void {
    abort();
    const own = new AbortController();
    controller = own;
    const { signal } = own;
    ended = ended
      .then(() => (signal.aborted ? undefined : probe((update) => { if (!signal.aborted) onUpdate(update); }, signal)))
      .catch(() => { if (!signal.aborted) onFailure(); });
  }
  return {
    start: begin,
    startRead: (read, onResult, onFailure) => { begin((emit, signal) => read(signal).then(emit), onResult, onFailure); },
    abort,
    async stop() {
      abort();
      await within(() => ended, stopWaitMs);
    },
  };
}
