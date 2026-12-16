import path from "node:path";
import type { SourceRules } from "../../backup/source.js";

/**
 * Claude Code's session stores for `jarbas backup`. Taken broadly because what a resume needs is not known yet. Never
 * `.credentials.json`, `~/.claude.json`, settings, plugins, caches, or telemetry.
 */
export function claudeBackupSource(home: string): SourceRules {
  return {
    label: "Claude Code",
    root: path.join(home, ".claude"),
    entries: {
      take: "only",
      names: [
        "projects", "file-history", "session-env", "sessions", "shell-snapshots", "paste-cache", "history.jsonl",
        "__store.db", "__store.db-wal", "__store.db-shm",
      ],
    },
  };
}
