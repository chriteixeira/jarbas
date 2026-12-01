import { useEffect, useRef, useState } from "react";
import { applyUpdate, failUnsettled, NO_PROBE } from "../inventory/rows.js";
import type { ProbeState } from "../inventory/rows.js";
import type { InventoryProbe } from "../inventory/probe.js";
import { createProbeRunner } from "../inventory/probe-runner.js";

/**
 * The Inventory screen's open state and its checks. The list stays mounted under the screen, so the shell keeps
 * everything else as it was. `shownNow` reads a ref that is set in the same tick as `show` and `hide`, because `visible`
 * changes only after a render: a key that arrives right after `i` must not reach a list the Inventory has taken over.
 * The checks are `createProbeRunner`'s: `hide` and the unmount abort them, `stop` aborts and waits (bounded) for them.
 */
export function useInventoryProbe(inventory: InventoryProbe) {
  const [runner] = useState(() => createProbeRunner());
  const [visible, setVisible] = useState(false);
  // What the probe has reported since the screen opened. It is replaced on every open.
  const [state, setState] = useState<ProbeState>(NO_PROBE);
  const shown = useRef(false);

  // Unmounting (quit) aborts what is still running, so no check outlives the screen.
  useEffect(() => () => { runner.abort(); }, [runner]);

  /** Opens the screen and starts its checks from `checking`. Does nothing when it is already open. */
  function show(): void {
    if (shown.current) return;
    shown.current = true;
    setState(NO_PROBE);
    setVisible(true);
    runner.start(inventory, (update) => { setState((current) => applyUpdate(current, update)); }, () => { setState(failUnsettled); });
  }

  /** Closes the screen. The checks that are still running are stopped, and the results still on their way are dropped. */
  function hide(): void {
    shown.current = false;
    runner.abort();
    setVisible(false);
  }

  return { visible, state, shownNow: (): boolean => shown.current, show, hide, stop: runner.stop };
}
