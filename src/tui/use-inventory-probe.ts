import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { applyUpdate, failMcp, failSkills, failVersions, NO_PROBE, restartMcp, restartSkills, restartVersions } from "../inventory/rows.js";
import type { ProbeState } from "../inventory/rows.js";
import type { InventoryProbe } from "../inventory/probe.js";
import { createProbeRunner } from "../inventory/probe-runner.js";
import type { ProbeRunner } from "../inventory/probe-runner.js";

/** Starts a run whose updates go into the state, and whose failure (it should not) settles what is still checking. */
function begin(runner: ProbeRunner, probe: InventoryProbe, setState: Dispatch<SetStateAction<ProbeState>>, fail: (state: ProbeState) => ProbeState): void {
  runner.start(probe, (update) => { setState((current) => applyUpdate(current, update)); }, () => { setState(fail); });
}

/**
 * The checks behind Home, the MCP servers area, and the Skills area, and what they have reported. Three runners, because they live differently:
 *
 * - the version checks start when the app mounts when the setup was saved before (`startVersions`), and when it is saved for the first time
 *   (the app then calls `restartVersions`): nothing runs before the first save. They run again on `restartVersions`
 *   (`r` on Home, or a save of the setup, after the sync has ended). Their results are kept in memory for the run. Leaving Home does not stop them: only unmounting, `stop` (before a
 *   handoff), and a restart do;
 * - the MCP read starts when the MCP servers area opens (`openMcp`) and is aborted when it closes (`closeMcp`). Nothing reads a config file
 *   on Home;
 * - the skills listing starts when the Skills area opens (`openSkills`) and is aborted when it closes (`closeSkills`), the same way: nothing lists
 *   a skill folder on Home.
 *
 * A sync and every open abort the version checks first (`abortVersions`, no wait), so no version check runs next to the programs they start. `stop` aborts both and waits, bounded, for them to end: no `--version` child started by Mirante may be alive when the terminal is handed
 * over. A version that was still being checked then shows `unknown` (see `failVersions`), so no cell stays on `checking` for good.
 */
export function useInventoryProbe(versionProbe: InventoryProbe, mcpProbe: InventoryProbe, skillsProbe: InventoryProbe, startVersions: boolean) {
  // Taken once: the app's probes are built once at start, and a changed prop must not start another run.
  const [probes] = useState(() => ({ versions: versionProbe, mcp: mcpProbe, skills: skillsProbe, start: startVersions }));
  const [versionRunner] = useState(() => createProbeRunner());
  const [mcpRunner] = useState(() => createProbeRunner());
  const [skillsRunner] = useState(() => createProbeRunner());
  const [state, setState] = useState<ProbeState>(NO_PROBE);

  // The first run starts with the first paint, unless nothing was saved yet. Unmounting (quit) aborts what is still running, so no check outlives the screen.
  useEffect(() => {
    if (probes.start) begin(versionRunner, probes.versions, setState, failVersions);
    return () => { versionRunner.abort(); mcpRunner.abort(); skillsRunner.abort(); };
  }, [probes, versionRunner, mcpRunner, skillsRunner]);

  /** Runs the version checks again from `checking`: the run in flight is aborted first. */
  function restartVersionsNow(): void {
    setState(restartVersions);
    begin(versionRunner, probes.versions, setState, failVersions);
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

  /** Opens the MCP servers area's read from `checking`. */
  function openMcp(): void {
    setState(restartMcp);
    begin(mcpRunner, probes.mcp, setState, failMcp);
  }

  /** The area closed: a read that is still running is stopped, and the result still on its way is dropped. */
  function closeMcp(): void {
    mcpRunner.abort();
  }

  /** Opens the Skills area's listing from `checking`. */
  function openSkills(): void {
    setState(restartSkills);
    begin(skillsRunner, probes.skills, setState, failSkills);
  }

  /** The area closed: a listing that is still running is stopped, and the result still on its way is dropped. */
  function closeSkills(): void {
    skillsRunner.abort();
  }

  /** Aborts every run and waits, for at most the stop wait, until they have ended. Never rejects. */
  async function stop(): Promise<void> {
    await Promise.all([versionRunner.stop(), mcpRunner.stop(), skillsRunner.stop()]);
    setState(failVersions);
  }

  return { state, restartVersions: restartVersionsNow, abortVersions, openMcp, closeMcp, openSkills, closeSkills, stop };
}
