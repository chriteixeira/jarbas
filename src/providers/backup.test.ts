import path from "node:path";
import { describe, expect, it } from "vitest";
import { takesEntry } from "../backup/source.js";
import { jarbasBackupSource } from "../backup/jarbas-source.js";
import { providerSchema } from "../catalog/catalog.js";
import { providerBackupSources } from "./backup.js";

const HOME = "/fake/home";

/** For each source: its root, top-level names it must take, and names it must never take (credentials first). */
const RULES = {
  "claude-code": {
    root: ".claude",
    takes: ["projects", "file-history", "session-env", "sessions", "shell-snapshots", "paste-cache", "history.jsonl", "__store.db", "__store.db-wal", "__store.db-shm"],
    never: [".credentials.json", "settings.json", "settings.local.json", "plugins", "cache", "telemetry", "statsig", "todos.json", "__store.db.bak"],
  },
  codex: {
    root: ".codex",
    takes: ["sessions", "session_index.jsonl", "history.jsonl", "external_agent_session_imports.json", "memories", "shell_snapshots", "thread_history_1.sqlite", "state_5.sqlite", "state_5.sqlite-wal", "memories_1.sqlite-shm", "goals_2.sqlite"],
    never: ["auth.json", "packages", "cache", ".tmp", "plugins", "log", "logs_2.sqlite", "queue", "config.toml", "version.json"],
  },
  opencode: {
    root: ".local/share/opencode",
    takes: ["storage", "opencode.db", "opencode.db-wal", "project", "tool-output"],
    never: ["auth.json", "bin", "log", "snapshot"],
  },
  jarbas: {
    root: ".jarbas",
    takes: ["catalog.json", "config.json"],
    never: ["update.json", "catalog.json.lock", "config.json.lock"],
  },
} as const;

describe("backup sources", () => {
  const sources = [...providerBackupSources(HOME), jarbasBackupSource(HOME)];

  it("has one source per provider, in the provider order, then Jarbas's own", () => {
    expect(sources.map((source) => source.id)).toEqual([...providerSchema.options, "jarbas"]);
  });

  for (const source of sources) {
    it(`${source.id} takes only what its rules say, under its root in the home folder`, () => {
      const rules = RULES[source.id as keyof typeof RULES];
      expect(source.root).toBe(path.join(HOME, rules.root));
      for (const name of rules.takes) expect(takesEntry(source.entries, name), name).toBe(true);
      for (const name of rules.never) expect(takesEntry(source.entries, name), name).toBe(false);
    });
  }
});
