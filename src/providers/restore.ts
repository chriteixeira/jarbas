import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import type { RestoreRules, RestoreSource } from "../backup/restore-rules.js";
import { providerBackupSources } from "./backup.js";
import { CLAUDE_RESTORE_RULES } from "./claude/restore.js";

/** Each provider's restore rules, or `null` when its sessions cannot be restored yet. A `Record`, so a new provider must say which. */
const RESTORE_RULES: Record<Provider, RestoreRules | null> = {
  "claude-code": CLAUDE_RESTORE_RULES,
  codex: null,
  opencode: null,
};

/** The stores a restore can write to, given the home folder: each provider with rules, at the root its backup source reads from. */
export function providerRestoreSources(home: string): RestoreSource[] {
  return providerBackupSources(home).flatMap((source) => {
    const provider = providerSchema.safeParse(source.id);
    const rules = provider.success ? RESTORE_RULES[provider.data] : null;
    return rules === null ? [] : [{ id: source.id, root: source.root, rules }];
  });
}
