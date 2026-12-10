import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { applyUpdate, failArea, failVersions, NO_PROBE, restartVersions, withArea } from "../../inventory/rows.js";
import type { AreaKey, AreaResults, ProbeState } from "../../inventory/rows.js";
import type { AreaRead, VersionProbe } from "../../inventory/probe.js";
import { createProbeRunner } from "../../inventory/probe-runner.js";
import type { ProbeRunner } from "../../inventory/probe-runner.js";
import type { Screen } from "../lib/areas.js";
import type { Provider } from "../../catalog/catalog.js";

type SetState = Dispatch<SetStateAction<ProbeState>>;

/** An area that reads when it opens: it owns its runner. */
interface AreaSlot {
  /** Shows `checking` and starts the read: of every allowed CLI, or of `only` (an agent's overview). */
  enter(only?: Provider): void;
  /** Stops a read that is still running and drops its result. */
  leave(): void;
  /** Stops it and waits, bounded, until it has ended. Never rejects. */
  stop(): Promise<void>;
}

/** The read of each area that reads when it opens, by area. The keys of this object are the one list of those areas. */
export type AreaReads = { [K in AreaKey]: AreaRead<AreaResults[K]> };

/** Starts the version checks: their updates go into the state, and a failure (it should not happen) settles what is still checking. */
function beginVersions(runner: ProbeRunner, probe: VersionProbe, setState: SetState): void {
  runner.start(probe, (update) => { setState((current) => applyUpdate(current, update)); }, () => { setState(failVersions); });
}

/** The areas whose result is dropped when their page closes, so it lives in memory only while the page is open: the account (its email and organisation). */
const FORGET_ON_LEAVE: ReadonlySet<AreaKey> = new Set(["account"]);

/**
 * One area's read. Entering it shows `checking` again and starts the read; its one result goes into the area's field, and a failure of the read
 * (it should not happen) settles the area as `unreadable`. The runner drops a result that arrives after the area closed. The result of an area of
 * `FORGET_ON_LEAVE` is also dropped from the state when it closes or stops.
 */
function areaSlot<K extends AreaKey>(area: K, reads: AreaReads, setState: SetState): AreaSlot {
  const read: AreaRead<AreaResults[K]> = reads[area];
  const runner = createProbeRunner();
  const forget = (): void => { if (FORGET_ON_LEAVE.has(area)) setState((current) => (current[area] === undefined ? current : withArea(current, area, undefined))); };
  return {
    enter(only) {
      setState((current) => withArea(current, area, undefined));
      runner.startRead((signal) => read(signal, only), (result) => { setState((current) => withArea(current, area, result)); }, () => { setState((current) => failArea(current, area)); });
    },
    leave() { runner.abort(); forget(); },
    async stop() { await runner.stop(); forget(); },
  };
}

/**
 * The checks behind Home, the MCP servers area, and the Skills area, and what they have reported. One runner for each, because they live differently:
 *
 * - the version checks start when the app mounts when `startVersions` is set, and otherwise when the app calls `restartVersions`: after the
 *   start-up sync has ended, or when the setup is saved for the first time. Nothing runs before the first save. They run again on `restartVersions`
 *   (`r` on Home, or a save of the setup, after the sync has ended). Their results are kept in memory for the run. Leaving Home does not stop them: only unmounting, `stop` (before a
 *   handoff), and a restart do;
 * - an area that reads (the MCP servers, the Skills) starts its read when the area opens (`enter`) and aborts it when it closes (`leave`), the same way for each:
 *   nothing reads a config file or lists a skill folder on Home. The screens with no read (Home, Sessions, Settings) do nothing on `enter` and `leave`;
 * - an agent's overview (`agent`) starts the reads the app names for it (`enterAgent`, narrowed to that one CLI) when it opens, and `leave("agent")` aborts
 *   them all. Only Claude Code's and Codex's overviews start the account read (`account`); its result is dropped from the state when the page closes.
 *
 * A sync and every open abort the version checks first (`abortVersions`, no wait), so no version check runs next to the programs they start. `stop` aborts every runner and waits, bounded, for them to end: no `--version` child started by Jarbas may be alive when the terminal is handed
 * over. A version that was still being checked then shows `unknown` (see `failVersions`), so no cell stays on `checking` for good.
 */
export function useInventoryProbe(versionProbe: VersionProbe, reads: AreaReads, startVersions: boolean) {
  // Taken once: the app's probes are built once at start, and a changed prop must not start another run.
  const [probes] = useState(() => ({ versions: versionProbe, start: startVersions }));
  const [versionRunner] = useState(() => createProbeRunner());
  const [state, setState] = useState<ProbeState>(NO_PROBE);
  const [areas] = useState(() => new Map<Screen | AreaKey, AreaSlot>((Object.keys(reads) as AreaKey[]).map((area) => [area, areaSlot(area, reads, setState)])));

  // The first run starts with the first paint, unless nothing was saved yet. Unmounting (quit) aborts what is still running, so no check outlives the screen.
  useEffect(() => {
    if (probes.start) beginVersions(versionRunner, probes.versions, setState);
    return () => { versionRunner.abort(); for (const slot of areas.values()) slot.leave(); };
  }, [probes, versionRunner, areas]);

  /** Runs the version checks again from `checking`: the run in flight is aborted first. */
  function restartVersionsNow(): void {
    setState(restartVersions);
    beginVersions(versionRunner, probes.versions, setState);
  }

  /**
   * Aborts the version checks without waiting: a program of a provider (OpenCode especially) must never be started by a version check
   * next to a sync or an open, which run those programs themselves. Cells that were still being checked show `unknown` (`settle`) or
   * go back to `checking` (a restart follows). Nothing starts again until `restartVersions`.
   */
  function abortVersions(show: "unknown" | "checking"): void {
    versionRunner.abort();
    setState(show === "unknown" ? failVersions : restartVersions);
  }

  /** A screen opened: an area that reads starts its read from `checking`. */
  function enter(screen: Screen): void {
    areas.get(screen)?.enter();
  }

  /** A screen closed: a read that is still running is stopped, and the result still on its way is dropped. The overview may have started both. */
  function leave(screen: Screen): void {
    if (screen === "agent") for (const slot of areas.values()) slot.leave();
    else areas.get(screen)?.leave();
  }

  /** An agent's overview opened: each area of `reads` starts its read of that one CLI, from `checking`. The app decides which it may (the saved setup); the read checks the config again. */
  function enterAgent(provider: Provider, reads: readonly AreaKey[]): void {
    for (const area of reads) areas.get(area)?.enter(provider);
  }

  /** Aborts every run and waits, for at most the stop wait, until they have ended. Never rejects. */
  async function stop(): Promise<void> {
    await Promise.all([versionRunner.stop(), ...[...areas.values()].map((slot) => slot.stop())]);
    setState(failVersions);
  }

  return { state, restartVersions: restartVersionsNow, abortVersions, enter, enterAgent, leave, stop };
}
