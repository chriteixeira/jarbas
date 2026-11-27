import { ProviderUnsupportedError } from "../types.js";
import { OpencodeError, runOpencode } from "./run.js";
import type { OpencodeOptions } from "./run.js";

/** The fixed notice for an OpenCode that is installed but older than 2.0. Shown instead of a failure. */
export const UPGRADE_NOTICE = "OpenCode 2.0 or newer is needed";
const MIN_MAJOR = 2;

/** `opencode --version` of 2.x and newer: `opencode v2.4.2`, with an optional pre-release or build suffix. */
const NEW_FORMAT = /^opencode v(\d+)\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]{1,40})?$/;
/** Version 1.x prints the bare number: `1.19.6`. */
const OLD_FORMAT = /^(\d+)\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]{1,40})?$/;

export type VersionVerdict = "supported" | "too-old" | "unknown";

/**
 * Reads the output of `opencode --version`. Only the `opencode vX.Y.Z` form with a major of 2 or more is
 * supported. A major below 2 in either form, or the bare number that version 1 prints, is "too old".
 * Anything else (empty, a placeholder script's text, a bare number of 2 or more) is "unknown". Pure.
 */
export function judgeVersion(stdout: string): VersionVerdict {
  const text = stdout.trim();
  const fresh = NEW_FORMAT.exec(text);
  if (fresh?.[1] !== undefined) return Number(fresh[1]) >= MIN_MAJOR ? "supported" : "too-old";
  const old = OLD_FORMAT.exec(text);
  return old?.[1] !== undefined && Number(old[1]) < MIN_MAJOR ? "too-old" : "unknown";
}

/**
 * Runs `opencode --version` and returns only when the program is version 2 or newer. The `api`
 * arguments are never sent to a program that has not passed this check: version 1 reads an unknown first
 * word as a project folder and would start its screen. A version 1 throws `ProviderUnsupportedError`;
 * a failed or unreadable check throws `OpencodeError` E_VERSION. `deadlineMs` is the time left.
 */
export async function requireVersionTwo(options: OpencodeOptions, deadlineMs: number): Promise<void> {
  if (deadlineMs <= 0) throw new OpencodeError("E_TIMEOUT");
  const result = await runOpencode({ ...options, deadlineMs }, ["--version"]);
  const verdict = result.code === 0 ? judgeVersion(result.stdout) : "unknown";
  if (verdict === "too-old") throw new ProviderUnsupportedError(UPGRADE_NOTICE);
  if (verdict === "unknown") throw new OpencodeError("E_VERSION");
}
