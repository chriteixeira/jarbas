import path from "node:path";
import type { SourceRules } from "../../backup/source.js";

/**
 * Codex's session stores for `jarbas backup`, with its SQLite stores and their `-wal` and `-shm` files (the prefixes). Never
 * `auth.json`, `packages`, `cache`, `.tmp`, `plugins`, logs, or the queue.
 */
export function codexBackupSource(home: string): SourceRules {
  return {
    label: "Codex",
    root: path.join(home, ".codex"),
    entries: {
      take: "only",
      names: ["sessions", "session_index.jsonl", "history.jsonl", "external_agent_session_imports.json", "memories", "shell_snapshots"],
      prefixes: ["thread_history_", "state_", "memories_", "goals_"],
    },
  };
}
