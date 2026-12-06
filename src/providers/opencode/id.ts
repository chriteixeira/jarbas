import { isNativeId } from "../../catalog/catalog.js";

/** True for an ID that may be stored or sent to `opencode`: `ses_` and letters and digits (`isNativeId`). */
export function isOpencodeId(id: unknown): id is string {
  return isNativeId("opencode", id);
}
