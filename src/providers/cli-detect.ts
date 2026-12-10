import fs from "node:fs/promises";
import path from "node:path";
import type { Provider } from "../catalog/catalog.js";
import { within } from "../process/within.js";
import { installMethod } from "./install-method.js";
import type { InstallMethod } from "./install-method.js";
import type { CliDetection, SessionLister } from "./types.js";

/**
 * The program name each provider's CLI is found under on PATH. Fixed text, safe to show. The one map: the listers detect by it, and
 * `src/launch/command.ts` re-exports it for the open checks and `open-native`.
 */
export const CLI_NAMES: Record<Provider, string> = { "claude-code": "claude", codex: "codex", opencode: "opencode" };

/** One detection may take this long. A slower one counts as not found, as before `list`. */
export const DETECT_TIMEOUT_MS = 2000;

export interface CliLookup {
  /** Environment to read PATH from (default: process.env). */
  env?: NodeJS.ProcessEnv;
  /** True when the file is an executable regular file (default: checks the real file system). */
  isExecutable?: (file: string) => Promise<boolean>;
}

/** True when `file` is a regular file (after following links) that this user may execute. Never throws. */
export async function isExecutableFile(file: string): Promise<boolean> {
  try {
    if (!(await fs.stat(file)).isFile()) return false;
    await fs.access(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Only absolute PATH entries are searched. Empty and relative entries (including `.`) are skipped:
 * POSIX reads them as the current directory, which Jarbas never searches, so a program planted in
 * the working directory cannot be found or run.
 */
function searchDirectories(pathValue: string | undefined): string[] {
  return (pathValue ?? "").split(path.delimiter).filter((entry) => path.isAbsolute(entry));
}

/**
 * Finds `command` on PATH by looking for an executable file in each absolute PATH directory.
 * Nothing is spawned. On success it returns the absolute path that was found, so that the caller
 * runs exactly that file. A name with a path separator is never searched for.
 */
export async function detectCli(command: string, lookup: CliLookup = {}): Promise<CliDetection> {
  if (command === "" || command.includes("/") || command.includes(path.sep)) return { cli: "not-found" };
  const isExecutable = lookup.isExecutable ?? isExecutableFile;
  for (const directory of searchDirectories((lookup.env ?? process.env).PATH)) {
    const candidate = path.resolve(directory, command);
    if (await isExecutable(candidate)) return { cli: "found", path: candidate };
  }
  return { cli: "not-found" };
}

/** Runs one detection under a timeout. A throw or a timeout counts as not found. */
export async function detectWithTimeout(detect: () => Promise<CliDetection>, timeoutMs: number): Promise<CliDetection> {
  return (await within(detect, timeoutMs)) ?? { cli: "not-found" };
}

/** The absolute path of the provider's CLI, or undefined. A throw, a timeout, or a non-absolute path counts as not found. */
export async function findCli(lister: SessionLister | undefined, timeoutMs: number): Promise<string | undefined> {
  if (!lister) return undefined;
  const detection = await detectWithTimeout(() => lister.detect(), timeoutMs);
  return detection.cli === "found" && detection.path !== undefined && path.isAbsolute(detection.path) ? detection.path : undefined;
}

/** Resolves links in a path to the real file (default: `fs.realpath`). Injected in tests. */
export type RealPath = (file: string) => Promise<string>;

/**
 * How `provider`'s program at `program` (the absolute path detection found) was installed: its links are resolved with `realpath` (nothing is
 * started, only the file system's links are followed) and the real path is mapped to a fixed label (`installMethod`). Only the label leaves this
 * function: the real path is never returned, stored, logged, or printed. A failure or a lookup longer than `timeoutMs` is `unknown`. Never rejects.
 */
export async function resolveInstallMethod(provider: Provider, program: string, timeoutMs: number, realpath: RealPath = fs.realpath): Promise<InstallMethod> {
  const method = await within(async () => installMethod(provider, await realpath(program)), timeoutMs);
  return method ?? "unknown";
}
