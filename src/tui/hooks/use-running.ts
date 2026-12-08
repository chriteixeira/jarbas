import { useEffect, useState } from "react";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { RunningRead, RunningSession } from "../../providers/running.js";

const NONE: RunningSession[] = [];

/**
 * The sessions that run right now, as the last read reported them, in memory only. A read starts only when the app asks (`refresh`): there is no
 * timer. It never makes the shell busy and never holds a key. One runner holds at most one read: a new one aborts the read in flight and starts behind
 * it, and the answer of an aborted read is dropped, so a late older answer never overwrites a newer one. A read that fails (it should not: the read
 * never rejects) clears the list. Unmounting aborts the read in flight; `abort` and `stop` are for quit and for handing the terminal over.
 */
export function useRunning(read: RunningRead | undefined) {
  // Taken once: the app's read is built once at start.
  const [source] = useState(() => read);
  const [runner] = useState(() => createProbeRunner());
  const [sessions, setSessions] = useState<RunningSession[]>(NONE);

  useEffect(() => () => { runner.abort(); }, [runner]);

  /** Starts a read; its answer replaces the list. Without a read (`read` absent) nothing happens. */
  function refresh(): void {
    if (source === undefined) return;
    runner.startRead(source, setSessions, () => { setSessions(NONE); });
  }

  return { sessions, refresh, abort: () => { runner.abort(); }, stop: () => runner.stop() };
}
