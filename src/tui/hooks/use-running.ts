import { useEffect, useRef, useState } from "react";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { RunningRead, RunningSession } from "../../providers/running.js";
import { useLatest } from "./use-latest.js";

const NONE: RunningSession[] = [];

/** Waits for the answer of a read: the list, or undefined when the read failed or was aborted. */
type Waiter = (sessions: RunningSession[] | undefined) => void;

/**
 * The sessions that run right now, as the last read reported them, in memory only. A read starts only when the app asks (`refresh`, `fresh`): there is no
 * timer. `getSessions` is the list for key handlers. `refresh` never makes the shell busy. `reading` is true while a read is in flight (the app shows it, and locks `r` and the read on open while it
 * is); `isReading` is the same for key handlers, so a second key in the same tick sees the read the first one started. One runner holds at most one
 * read: a new one aborts the read in flight and starts behind it, and the answer of an aborted read is dropped, so a late older answer never
 * overwrites a newer one. A read that fails (it should not: the read never rejects) clears the list. Unmounting aborts the read in flight; `abort`
 * is for quit and for Escape during a decision, `stop` for handing the terminal over, and both end `reading` too (an aborted read never answers).
 */
export function useRunning(read: RunningRead | undefined) {
  // Taken once: the app's read is built once at start.
  const [source] = useState(() => read);
  const [runner] = useState(() => createProbeRunner());
  const [sessions, getSessions, setSessions] = useLatest<RunningSession[]>(NONE);
  const [reading, isReading, setReading] = useLatest(false);
  // Those who wait for the answer of the read in flight (`fresh`). Each gets it once; an abort gives them undefined.
  const waiters = useRef<Waiter[]>([]);

  useEffect(() => () => { runner.abort(); }, [runner]);

  function settle(found: RunningSession[] | undefined): void {
    const waiting = waiters.current;
    waiters.current = [];
    for (const waiter of waiting) waiter(found);
  }

  /** Starts a read; its answer replaces the list. Without a read (`read` absent) nothing happens. */
  function refresh(): void {
    if (source === undefined) return;
    settle(undefined); // The read in flight is aborted: whoever waited for it gets no answer.
    setReading(true);
    runner.startRead(source, (found) => { setSessions(found); setReading(false); settle(found); }, () => { setSessions(NONE); setReading(false); settle(undefined); });
  }

  /**
   * The answer of a read made now, for a decision (Enter on a running session): the read in flight when there is one (it serves), else a new one,
   * started as `refresh` starts it, so its answer replaces the list too. Undefined when there is no read, it fails, or it is aborted (quit).
   */
  function fresh(): Promise<RunningSession[] | undefined> {
    if (source === undefined) return Promise.resolve(undefined);
    if (!isReading()) refresh();
    return new Promise((resolve) => { waiters.current.push(resolve); });
  }

  function abort(): void {
    runner.abort();
    setReading(false);
    settle(undefined);
  }

  function stop(): Promise<void> {
    setReading(false);
    settle(undefined);
    return runner.stop();
  }

  return { sessions, getSessions, reading, isReading, refresh, fresh, abort, stop };
}
