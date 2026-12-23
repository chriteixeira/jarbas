import { useEffect, useRef } from "react";
import type { useBusy } from "./use-busy.js";

/** The passes of a restore (the scan, the folder search, the restore), each its own busy state. */
type RestoreWorkKind = "scanning" | "searching" | "restoring";

/** Runs one pass busy, with the signal that Escape and quit abort. Undefined when it could not start (the shell is busy) or Jarbas quit meanwhile. */
export type RunRestoreWork = <T>(kind: RestoreWorkKind, work: (signal: AbortSignal) => Promise<T>) => Promise<T | undefined>;

interface RestoreWorkArgs {
  busy: Pick<ReturnType<typeof useBusy>, "begin" | "end">;
  /** Set on quit, never cleared. */
  quitting: { readonly current: boolean };
}

/** The pass that runs: its controller, and the promise that settles once it has ended (its temporary file removed). */
interface Running {
  controller: AbortController;
  ended: Promise<unknown>;
}

/**
 * The scan, the folder search, and the restore of the Restore area, one at a time, with the shell busy for as long as each runs. Escape (`cancel`) aborts the pass, which
 * then ends by itself: the shell stays busy until it has, so the page shows what was placed before the stop. Quit (`stop`) aborts it and waits for it to end,
 * so no temporary file is left in a store. Unmounting aborts it too.
 */
export function useRestoreWork({ busy, quitting }: RestoreWorkArgs) {
  const running = useRef<Running | undefined>(undefined);

  const run: RunRestoreWork = async (kind, work) => {
    if (quitting.current || !busy.begin(kind)) return undefined;
    const controller = new AbortController();
    const ended = work(controller.signal);
    running.current = { controller, ended };
    try {
      const result = await ended;
      return quitting.current ? undefined : result;
    } finally {
      running.current = undefined;
      if (!quitting.current) busy.end();
    }
  };

  /** Escape while a pass runs: aborts it. Does nothing otherwise. */
  function cancel(): void {
    running.current?.controller.abort();
  }

  /** Aborts the pass that runs, if any, and resolves once it has ended. Never rejects. */
  async function stop(): Promise<void> {
    const current = running.current;
    if (current === undefined) return;
    current.controller.abort();
    await current.ended.catch(() => undefined);
  }

  useEffect(() => () => { running.current?.controller.abort(); }, []);

  return { run, cancel, stop };
}
