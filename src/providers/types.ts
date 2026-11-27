import type { Provider } from "../catalog/catalog.js";

/** Metadata a provider reports about one session. Never carries the first prompt or conversation content. */
export interface DiscoveredSession {
  provider: Provider;
  nativeSessionId: string;
  projectPath: string;
  nativeTitle?: string;
  nativeCreatedAt?: string;
  nativeUpdatedAt: string;
  gitBranch?: string;
  /** Size of the session's native file in bytes, when the provider reports it (Claude Code only). Metadata only. */
  sizeBytes?: number;
}

export interface ListResult {
  sessions: DiscoveredSession[];
  /** Sessions the provider reported but that could not be mapped safely. */
  skipped: number;
  /**
   * IDs of skipped sessions that are valid catalog IDs. The provider did report them, so sync
   * must not mark an existing entry for one of them as missing.
   */
  skippedIds?: string[];
  /**
   * False when the provider stopped reading before the end of its listing. The sessions are
   * still added and refreshed, but sync must not mark anything of this provider as missing.
   * Absent means complete.
   */
  complete?: boolean;
}

/**
 * Whether the provider's own command-line program resolves on PATH. Nothing is spawned to find out.
 * `path` is the absolute path that was found. It is for spawning only and is never printed or stored.
 */
export interface CliDetection {
  cli: "found" | "not-found";
  path?: string;
}

export interface SessionLister {
  provider: Provider;
  /** True when listing runs the provider's CLI, so a missing CLI means the provider cannot be listed. */
  needsCli?: boolean;
  detect(): Promise<CliDetection>;
  list(): Promise<ListResult>;
  /**
   * Optional. Asks the provider whether one session still exists: true when it does, false only when
   * the provider definitely has no such session. A throw means "unknown", never "gone". Only the fact
   * of existence is returned, nothing from the session. A provider without it is never checked.
   * It may also throw `ProviderUnsupportedError` when the provider's program is definitely not usable
   * (OpenCode older than 2.0): the open is then refused. Any other throw is unknown.
   */
  exists?(nativeSessionId: string, projectPath: string): Promise<boolean>;
}

/**
 * Thrown by a lister whose CLI turned out to be missing when it was started, although detection
 * found it. Sync treats it as "not installed", not as a failure. The message is fixed text.
 */
export class ProviderUnavailableError extends Error {
  constructor() {
    super("provider CLI is not installed");
    this.name = "ProviderUnavailableError";
  }
}

/**
 * Thrown by a lister whose CLI is installed but definitely not usable (for example OpenCode 1.x). Sync
 * reports it as one fixed notice, not as a failure: it is not an error to fix, and it does not change
 * the exit code. From `exists` it makes the open refuse. The message is fixed text chosen by the
 * provider module and is safe to print.
 */
export class ProviderUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderUnsupportedError";
  }
}
