import path from "node:path";
import type { BackupSource } from "./source.js";

/** Jarbas's own data folder: the catalog and the config. Never the lock or the update check's cache. */
export function jarbasBackupSource(home: string): BackupSource {
  return {
    id: "jarbas",
    label: "Jarbas",
    root: path.join(home, ".jarbas"),
    entries: { take: "only", names: ["catalog.json", "config.json"] },
  };
}
