import path from "node:path";
import type { SourceRules } from "../../backup/source.js";

/** OpenCode's data folder for `jarbas backup`: everything but the credentials, its own program, logs, and snapshots. */
export function opencodeBackupSource(home: string): SourceRules {
  return {
    label: "OpenCode",
    root: path.join(home, ".local", "share", "opencode"),
    entries: { take: "all-except", names: ["auth.json", "bin", "log", "snapshot"] },
  };
}
