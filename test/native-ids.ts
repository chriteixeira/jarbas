import { createHash } from "node:crypto";

/**
 * A valid native session ID for a test label, so tests can keep readable labels such as "s1": the same
 * label always gives the same ID, and different labels give different IDs. Claude Code and Codex get a
 * UUID, OpenCode `ses_` and letters and digits, so the ID passes `isNativeId`. `provider` is a plain
 * string so CLI tests can pass an option value.
 */
export function fakeId(label: string, provider = "claude-code"): string {
  const hex = createHash("sha256").update(label).digest("hex");
  if (provider === "opencode") return `ses_${hex.slice(0, 26)}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
