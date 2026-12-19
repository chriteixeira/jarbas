import { isNativeId } from "../../catalog/catalog.js";
import type { RestoreRules } from "../../backup/restore-rules.js";

/** Longer project folder names are cut and get a hash of the whole folder (as the Agent SDK's `sanitizePath` does). */
const MAX_KEY_LENGTH = 200;
const TRANSCRIPT = ".jsonl";

/** The 32-bit string hash the Agent SDK uses for long project folder names, over UTF-16 code units. */
function stringHash(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  return hash;
}

/** Claude Code's project folder name for a working folder: every character but an ASCII letter or digit becomes `-`. */
export function claudeProjectKey(folder: string): string {
  const key = folder.replace(/[^a-zA-Z0-9]/g, "-");
  return key.length <= MAX_KEY_LENGTH ? key : `${key.slice(0, MAX_KEY_LENGTH)}-${Math.abs(stringHash(folder)).toString(36)}`;
}

function sessionOf(name: string): string | undefined {
  if (!name.endsWith(TRANSCRIPT)) return undefined;
  const id = name.slice(0, -TRANSCRIPT.length);
  return isNativeId("claude-code", id) ? id : undefined;
}

/**
 * What `jarbas backup restore` puts back for one Claude Code project: `projects/<key>/` (transcripts, their side folders, memory),
 * and `file-history/<id>/` and `session-env/<id>/` of its sessions. Never `history.jsonl`, `__store.db`, `sessions`,
 * `shell-snapshots`, or `paste-cache`.
 */
export const CLAUDE_RESTORE_RULES: RestoreRules = {
  projects: "projects",
  keyOf: claudeProjectKey,
  sessionOf,
  sessionStores: ["file-history", "session-env"],
  folderField: "cwd",
  transcriptSuffix: TRANSCRIPT,
};
