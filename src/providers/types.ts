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
}

export interface SessionLister {
  provider: Provider;
  list(): Promise<ListResult>;
}
