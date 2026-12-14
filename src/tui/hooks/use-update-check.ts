import { useEffect, useRef, useState } from "react";
import type { UpdateCheck, UpdateNotice } from "../../update/check.js";

/**
 * The update check of the app. `start` runs one beside whatever else runs: it never makes the shell busy and holds no key, and a new start aborts the one in
 * flight (so at most one runs). The app calls it after the first draw and each time Home is shown again, never on a timer. A notice reaches `onNotice` only
 * while its check was not aborted; a check that finds nothing calls nothing, so a notice already shown stays. `abort` is for a handoff, `stop` for quit
 * (it also refuses later starts), and unmounting aborts too. Without a `check` nothing happens.
 */
export function useUpdateCheck(check: UpdateCheck | undefined, onNotice: (notice: UpdateNotice) => void) {
  // Taken once: the app's check is built once at start.
  const [source] = useState(() => check);
  const running = useRef<AbortController | undefined>(undefined);
  const stopped = useRef(false);

  useEffect(() => () => { running.current?.abort(); }, []);

  function abort(): void {
    running.current?.abort();
  }

  function start(): void {
    if (source === undefined || stopped.current) return;
    abort();
    const controller = new AbortController();
    running.current = controller;
    void source(controller.signal).then((notice) => { if (!controller.signal.aborted && notice) onNotice(notice); }, () => undefined);
  }

  function stop(): void {
    stopped.current = true;
    abort();
  }

  return { start, abort, stop };
}
