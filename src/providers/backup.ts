import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import type { BackupSource, SourceRules } from "../backup/source.js";
import { claudeBackupSource } from "./claude/backup.js";
import { codexBackupSource } from "./codex/backup.js";
import { opencodeBackupSource } from "./opencode/backup.js";

/** Each provider's backup source, given the home folder. A `Record`, so a new provider fails to compile until it declares one. */
const BACKUP_SOURCES: Record<Provider, (home: string) => SourceRules> = {
  "claude-code": claudeBackupSource,
  codex: codexBackupSource,
  opencode: opencodeBackupSource,
};

/** The backup sources of every provider, in the provider order, each with the provider id as its source id. */
export function providerBackupSources(home: string): BackupSource[] {
  return providerSchema.options.map((provider) => ({ id: provider, ...BACKUP_SOURCES[provider](home) }));
}
