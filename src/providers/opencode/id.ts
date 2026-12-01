import { nativeIdSchema } from "../../catalog/catalog.js";

/** OpenCode's own ID rule: `ses_` first. */
export const OPENCODE_ID_PREFIX = "ses_";

/** True for an ID that may be stored or sent to `opencode`: it passes the catalog's session ID rules and starts with `ses_`. */
export function isOpencodeId(id: unknown): id is string {
  return nativeIdSchema.safeParse(id).success && typeof id === "string" && id.startsWith(OPENCODE_ID_PREFIX);
}
