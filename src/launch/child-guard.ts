/** The part of a child process that the guard needs. */
export interface Killable {
  kill(signal?: NodeJS.Signals): boolean;
}

/** Where the handlers are registered. `process` satisfies it. Injected in tests. */
export interface GuardHook {
  once(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

/** Signals that end Mirante when nothing handles them: a closed terminal and a plain `kill`. */
const FATAL_SIGNALS = ["SIGHUP", "SIGTERM"] as const;

/** Sends `signal` to Mirante itself, after the guard's handlers are gone, so the default action ends it. */
function raiseOnSelf(signal: NodeJS.Signals): void {
  process.kill(process.pid, signal);
}

/**
 * Keeps a child from outliving Mirante while it is alive. A synchronous "exit" handler SIGKILLs it
 * when Mirante exits normally. A SIGHUP or SIGTERM kills it, removes every handler, and sends the
 * same signal to Mirante again, so Mirante still dies of it (Node does not emit "exit" for those).
 * SIGKILL of Mirante cannot be handled, so the child can still outlive it then.
 * Returns the function that removes every handler. Call it when the child ends. It is safe to call twice.
 */
export function guardChild(child: Killable, hook: GuardHook = process, raise: (signal: NodeJS.Signals) => void = raiseOnSelf): () => void {
  const kill = (): void => {
    try { child.kill("SIGKILL"); } catch { /* The child may already be gone. */ }
  };
  const handlers = new Map<string, () => void>([["exit", kill]]);
  const release = (): void => {
    for (const [event, handler] of handlers) hook.off(event, handler);
    handlers.clear();
  };
  for (const signal of FATAL_SIGNALS) {
    handlers.set(signal, () => {
      kill();
      release();
      raise(signal);
    });
  }
  for (const [event, handler] of handlers) hook.once(event, handler);
  return release;
}
