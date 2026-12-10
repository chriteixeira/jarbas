import { useEffect, useState } from "react";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { RunningRead, RunningSession } from "../../providers/running.js";
import { useLatest } from "./use-latest.js";

const NONE: RunningSession[] = [];

/**
 * The sessions that run right now, as the last read reported them, in memory only. A read starts only when the app asks (`refresh`): there is no
 * timer. It never makes the shell busy. `reading` is true while a read is in flight (the app shows it, and locks `r` and the read on open while it
 * is); `isReading` is the same for key handlers, so a second key in the same tick sees the read the first one started. One runner holds at most one
 * read: a new one aborts the read in flight and starts behind it, and the answer of an aborted read is dropped, so a late older answer never
 * overwrites a newer one. A read that fails (it should not: the read never rejects) clears the list. Unmounting aborts the read in flight; `abort`
 * and `stop` are for quit and for handing the terminal over, and end `reading` too (an aborted read never answers).
 */
export function useRunning(read: RunningRead | undefined) {
  // Taken once: the app's read is built once at start.
  const [source] = useState(() => read);
  const [runner] = useState(() => createProbeRunner());
  const [sessions, setSessions] = useState<RunningSession[]>(NONE);
  const [reading, isReading, setReading] = useLatest(false);

  useEffect(() => () => { runner.abort(); }, [runner]);

  /** Starts a read; its answer replaces the list. Without a read (`read` absent) nothing happens. */
  function refresh(): void {
    if (source === undefined) return;
    setReading(true);
    runner.startRead(source, (found) => { setSessions(found); setReading(false); }, () => { setSessions(NONE); setReading(false); });
  }

  function abort(): void {
    runner.abort();
    setReading(false);
  }

  function stop(): Promise<void> {
    setReading(false);
    return runner.stop();
  }

  return { sessions, reading, isReading, refresh, abort, stop };
}
