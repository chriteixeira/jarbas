import { z } from "zod";
import { nativeIdSchema } from "../../catalog/catalog.js";
import { ProviderUnsupportedError } from "../types.js";
import { OpencodeError, runOpencode } from "./run.js";
import type { OpencodeOptions } from "./run.js";
import { requireVersionTwo } from "./version.js";

/**
 * The processes of one check (the version check and the lookup) share one deadline, then a wait after
 * SIGTERM and one after SIGKILL. The whole check, detection of the program included, must end before
 * `EXISTS_TIMEOUT_MS` in `launch/open.ts` (2000 ms), after which the open goes on: no `opencode` started
 * by Mirante may still be alive when the terminal is handed to the real one.
 */
export const EXISTS_DEADLINE_MS = 1200;
export const EXISTS_GRACE_MS = 300;
/** The longest the whole check can take from the start, detection included: `EXISTS_TIMEOUT_MS` must stay above it. */
export const EXISTS_WORST_CASE_MS = EXISTS_DEADLINE_MS + 2 * EXISTS_GRACE_MS;

const OPENCODE_ID_PREFIX = "ses_";

/**
 * "unsupported" is a definite answer that the program is not version 2 or newer (a version 1 string, or
 * a version check that exits with an error or prints something unreadable). A timeout or a failure to
 * start the program is "unknown", never "unsupported".
 */
export type SessionCheck = "exists" | "missing" | "unsupported" | "unknown";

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

/** True for an ID that may be sent: it passes the catalog rules and starts with `ses_`. */
function sendable(id: string): boolean {
  return nativeIdSchema.safeParse(id).success && id.startsWith(OPENCODE_ID_PREFIX);
}

/** What a failed step means: a definite "not version 2" from the version check, else unknown. */
function failureCheck(error: unknown): SessionCheck {
  const definite = error instanceof ProviderUnsupportedError || (error instanceof OpencodeError && error.code === "E_VERSION");
  return definite ? "unsupported" : "unknown";
}

/**
 * Asks `opencode api session.get --standalone` whether one session still exists, after the version
 * check (a version 1 program must never get `api`). Only an exit 1 with the `SessionNotFoundError` tag
 * is "missing". A version check that says the program is not version 2 is "unsupported". Any other
 * failure, a timeout, or an odd reply is "unknown", and an ID that fails the rules never starts a
 * process. Nothing from the reply is kept. `deadlineMs` is the time the processes may run.
 */
export async function checkOpencodeSession(options: OpencodeOptions, id: string, deadlineMs = EXISTS_DEADLINE_MS): Promise<SessionCheck> {
  if (!sendable(id)) return "unknown";
  const started = Date.now();
  const bounded = { ...options, graceMs: options.graceMs ?? EXISTS_GRACE_MS };
  try {
    await requireVersionTwo(bounded, deadlineMs);
  } catch (error) {
    return failureCheck(error); // The reason is dropped: it could quote the input.
  }
  const left = deadlineMs - (Date.now() - started);
  if (left <= 0) return "unknown";
  try {
    const result = await runOpencode({ ...bounded, deadlineMs: left }, ["api", "session.get", "--param", `sessionID=${id}`, "--standalone"]);
    return judge(result.code, result.stdout, id);
  } catch {
    return "unknown";
  }
}

export interface ExistsBudget {
  /** The whole check, detection included (default `EXISTS_WORST_CASE_MS`). Tests make it small. */
  totalMs?: number;
  graceMs?: number;
  now?: () => number;
}

/** Resolves with the promise's value, or undefined when `milliseconds` pass first. A late failure of the promise is dropped. */
async function within<T>(promise: Promise<T>, milliseconds: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => { resolve(undefined); }, Math.max(0, milliseconds)); });
  promise.catch(() => undefined);
  try {
    return await Promise.race([promise, timeout]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `checkOpencodeSession` with one clock for everything that can take time: finding the program (`find`),
 * the version check, the lookup, and the kill graces. The processes get what is left of the budget after
 * detection, less the two graces, so the whole check ends inside `totalMs`. A step whose budget is used
 * up is skipped, and the answer is "unknown". `find` is never given more time than the processes would have.
 */
export async function checkOpencodeSessionWithin(find: () => Promise<OpencodeOptions>, id: string, budget: ExistsBudget = {}): Promise<SessionCheck> {
  if (!sendable(id)) return "unknown";
  const now = budget.now ?? Date.now;
  const graceMs = budget.graceMs ?? EXISTS_GRACE_MS;
  const processMs = (budget.totalMs ?? EXISTS_WORST_CASE_MS) - 2 * graceMs;
  const started = now();
  const options = await within(find(), processMs);
  const left = processMs - (now() - started);
  if (options === undefined || left <= 0) return "unknown";
  return checkOpencodeSession({ ...options, graceMs }, id, left);
}
