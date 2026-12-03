import { isLaunchRequest } from "../../../launch/open.js";
import type { LaunchRequest } from "../../../launch/open.js";

/**
 * What the app exits with when the user chose a way of opening that leaves Jarbas: the command to
 * run once the terminal is free. It already passed every check. `runTui` returns it and the CLI
 * starts the command after Ink has unmounted. Quitting any other way returns nothing.
 */
export interface TuiResult {
  launch: LaunchRequest;
}

/** Ink resolves `waitUntilExit()` with whatever the app passed to `exit`, typed as unknown: this narrows it. */
export function isTuiResult(value: unknown): value is TuiResult {
  return typeof value === "object" && value !== null && "launch" in value && isLaunchRequest(value.launch);
}
