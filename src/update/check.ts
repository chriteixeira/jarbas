import { effectiveCheckUpdates } from "../config/setup.js";
import type { Setup } from "../config/setup.js";
import type { UpdateCache } from "./cache.js";
import type { UpdateCommand } from "./install-method.js";
import { isNewer, parseLatest } from "./latest.js";
import type { FetchLatest } from "./registry-fetch.js";

/** The registry is asked at most once in this time: an hour. */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** What Home shows: the newer version, and the command that installs it (none for a source clone). */
export interface UpdateNotice {
  version: string;
  command: UpdateCommand | undefined;
}

/** Asks for a newer Jarbas and resolves with what Home shows, or undefined for nothing. Never rejects. */
export type UpdateCheck = (signal: AbortSignal) => Promise<UpdateNotice | undefined>;

/** The parts of the config that decide the check. */
interface UpdateGate {
  setup: Pick<Setup, "saved" | "offered">;
  checkUpdates?: boolean;
}

/** True when the variable is set at all, to any value, the empty text included. */
const isSet = (value: string | undefined): boolean => value !== undefined;

/**
 * The one rule for the update check: the setup was saved, "Check for updates" counts as checked (`effectiveCheckUpdates`: the stored answer, else
 * checked for a setup saved before the option existed), and neither `CI` nor `NO_UPDATE_NOTIFIER` is set.
 */
export function updateCheckAllowed(config: UpdateGate, env: NodeJS.ProcessEnv): boolean {
  return config.setup.saved && effectiveCheckUpdates(config) && !isSet(env.CI) && !isSet(env.NO_UPDATE_NOTIFIER);
}

/** True when the stored try is less than an hour old. A time in the future (the clock was moved back) is not fresh: the registry is asked again. */
export function isFresh(cache: UpdateCache, now: Date): boolean {
  const age = now.getTime() - Date.parse(cache.checkedAt);
  return age >= 0 && age < CHECK_INTERVAL_MS;
}

export interface UpdateCheckDeps {
  /** Reads the config again and applies `updateCheckAllowed`. A config that cannot be read allows nothing. */
  allowed: () => Promise<boolean>;
  readCache: () => Promise<UpdateCache | undefined>;
  writeCache: (cache: UpdateCache) => Promise<void>;
  fetchLatest: FetchLatest;
  now: () => Date;
  /** The running version, `JARBAS_VERSION`. */
  current: string;
  /** The update command for this install, asked only when there is a newer version to show. */
  command: () => Promise<UpdateCommand | undefined>;
}

/** The version to compare: the stored one while it is fresh, else the registry's (stored with the time, also when the try failed). */
async function latestVersion(deps: UpdateCheckDeps, signal: AbortSignal): Promise<string | undefined> {
  const cache = await deps.readCache();
  if (cache !== undefined && isFresh(cache, deps.now())) return cache.version;
  const text = await deps.fetchLatest(signal);
  if (signal.aborted) return undefined;
  // A try that failed keeps the version of an earlier answer, so a known newer version does not disappear for an hour.
  const version = (text === undefined ? undefined : parseLatest(text)) ?? cache?.version;
  await deps.writeCache({ checkedAt: deps.now().toISOString(), version });
  return version;
}

/**
 * The update check of the terminal UI. Nothing at all (no file read, no request) unless `allowed`. A fresh stored version is used without a
 * request (the check runs at start and each time Home is shown again, so most runs end here). Every failure (offline, timeout, a bad answer, an abort) and a version that is not newer than `current` give undefined, with no text.
 */
export async function checkForUpdate(deps: UpdateCheckDeps, signal: AbortSignal): Promise<UpdateNotice | undefined> {
  try {
    if (signal.aborted || !(await deps.allowed()) || signal.aborted) return undefined;
    const version = await latestVersion(deps, signal);
    if (signal.aborted || version === undefined || !isNewer(version, deps.current)) return undefined;
    return { version, command: await deps.command() };
  } catch {
    return undefined;
  }
}
