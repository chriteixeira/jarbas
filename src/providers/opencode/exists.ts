import { z } from "zod";
import { nativeIdSchema } from "../../catalog/catalog.js";
import { runOpencode } from "./run.js";
import type { OpencodeOptions } from "./run.js";
import { requireVersionTwo } from "./version.js";

/**
 * One deadline for the version check and the lookup. With two grace waits the worst case
 * (`EXISTS_WORST_CASE_MS`) stays below `EXISTS_TIMEOUT_MS` in `launch/open.ts` (2000 ms), after which the
 * open goes on: no `opencode` may still be running then, because the terminal is handed to the real one.
 */
export const EXISTS_DEADLINE_MS = 1200;
export const EXISTS_GRACE_MS = 300;
export const EXISTS_WORST_CASE_MS = EXISTS_DEADLINE_MS + 2 * EXISTS_GRACE_MS;

const OPENCODE_ID_PREFIX = "ses_";

export type SessionCheck = "exists" | "missing" | "unknown";

const foundSchema = z.object({ data: z.object({ id: z.string() }) });
/** Only the `_tag` of an error body is read. `message` and `sessionID` quote the input and are never kept. */
const errorSchema = z.object({ _tag: z.string() });
const NOT_FOUND_TAG = "SessionNotFoundError";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function judge(code: number | null, stdout: string, id: string): SessionCheck {
  const body = parseJson(stdout);
  if (code === 0) return foundSchema.safeParse(body).data?.data.id === id ? "exists" : "unknown";
  if (code === 1) return errorSchema.safeParse(body).data?._tag === NOT_FOUND_TAG ? "missing" : "unknown";
  return "unknown";
}

/**
 * Asks `opencode api session.get --standalone` whether one session still exists, after the version
 * check (a version 1 program must never get `api`). Only an exit 1 with the `SessionNotFoundError` tag
 * is "missing". Any failure, timeout, or odd reply is "unknown", and an ID that fails the rules never
 * starts a process. Nothing from the reply is kept.
 */
export async function checkOpencodeSession(options: OpencodeOptions, id: string, deadlineMs = EXISTS_DEADLINE_MS): Promise<SessionCheck> {
  if (!nativeIdSchema.safeParse(id).success || !id.startsWith(OPENCODE_ID_PREFIX)) return "unknown";
  const started = Date.now();
  const bounded = { ...options, graceMs: options.graceMs ?? EXISTS_GRACE_MS };
  try {
    await requireVersionTwo(bounded, deadlineMs);
    const left = deadlineMs - (Date.now() - started);
    if (left <= 0) return "unknown";
    const result = await runOpencode({ ...bounded, deadlineMs: left }, ["api", "session.get", "--param", `sessionID=${id}`, "--standalone"]);
    return judge(result.code, result.stdout, id);
  } catch {
    return "unknown"; // The reason is dropped: it could quote the input.
  }
}
