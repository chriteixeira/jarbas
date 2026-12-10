import type { CatalogEntry } from "../../catalog/catalog.js";
import type { RunningSession, RunningStatus } from "../../providers/running.js";

/** When the same session is reported twice, the status that asks most of the user wins: waiting, then busy, then idle. */
const RANK: Record<RunningStatus, number> = { idle: 0, busy: 1, waiting: 2 };

/**
 * The process ID of `entry` among the running sessions (same provider and native ID), or undefined when it does not run or is missing. When the
 * same session is reported twice, the first report counts. The ID is for the jump only and is never shown or kept.
 */
export function runningPid(entry: CatalogEntry, sessions: readonly RunningSession[]): number | undefined {
  if (entry.missing) return undefined;
  return sessions.find((session) => session.provider === entry.provider && session.nativeId === entry.nativeSessionId)?.pid;
}

/**
 * The status of each catalog entry that runs right now, by catalog ID. An entry matches a running session by provider and native ID. Missing entries
 * are left out (the list and Home's count do not show them), and so are running sessions that are not in the catalog.
 */
export function runningByEntry(entries: readonly CatalogEntry[], sessions: readonly RunningSession[]): ReadonlyMap<string, RunningStatus> {
  const byNative = new Map<string, RunningStatus>();
  for (const session of sessions) {
    const key = `${session.provider}\u0000${session.nativeId}`;
    const known = byNative.get(key);
    if (known === undefined || RANK[session.status] > RANK[known]) byNative.set(key, session.status);
  }
  const result = new Map<string, RunningStatus>();
  for (const entry of entries) {
    const status = entry.missing ? undefined : byNative.get(`${entry.provider}\u0000${entry.nativeSessionId}`);
    if (status !== undefined) result.set(entry.id, status);
  }
  return result;
}
