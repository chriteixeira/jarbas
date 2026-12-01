/** What `raceTimeout` resolves with when the time ran out first. */
export const TIMED_OUT: unique symbol = Symbol("timed out");

/**
 * Runs `task` (a function, so a synchronous throw is a rejection like any other) and resolves with its value,
 * or with `TIMED_OUT` when `milliseconds` pass first. A failure of the task before the time is up rejects with
 * the task's own error. The timer is always cleared. A failure that comes after the time is up is dropped: the
 * race has already subscribed to it, so it is never an unhandled rejection.
 */
export async function raceTimeout<T>(task: () => T | PromiseLike<T>, milliseconds: number): Promise<T | typeof TIMED_OUT> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => { timer = setTimeout(() => { resolve(TIMED_OUT); }, Math.max(0, milliseconds)); });
  try {
    return await Promise.race([Promise.resolve().then(task), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** `raceTimeout` that never rejects: a timeout and a failure both come back as `undefined`, for a caller that treats them alike. */
export async function within<T>(task: () => T | PromiseLike<T>, milliseconds: number): Promise<T | undefined> {
  try {
    const result = await raceTimeout(task, milliseconds);
    return result === TIMED_OUT ? undefined : result;
  } catch {
    return undefined;
  }
}
