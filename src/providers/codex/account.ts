import { z } from "zod";
import { UNSAFE, fit } from "../../text.js";
import { JARBAS_VERSION } from "../../version.js";
import { AppServerError, withAppServer } from "./app-server.js";
import type { AppServerClient, AppServerOptions } from "./app-server.js";

/** The longest email or workspace name that is kept, in characters. A longer one is left out, never cut: a cut address would be a wrong one. */
export const ACCOUNT_TEXT_MAX = 80;
/** The longest plan name that is kept, in terminal cells. A longer one is cut and ends in an ellipsis. */
export const PLAN_TEXT_MAX = 24;
/** The longest usage window that is named by its length (one year). A longer one, or a length that is not whole hours, gets the generic label. */
export const MAX_WINDOW_MINUTES = 366 * 24 * 60;

/** One usage limit window: how much of it is used, how long it is, and when it resets. Nothing else of the window is kept. */
export interface UsageWindow {
  /** The share used, rounded and clamped to 0..100. */
  usedPercent: number;
  /** The window's length in minutes, when Codex gave a whole positive number. */
  windowDurationMins?: number;
  /** When the window resets, in Unix seconds, when Codex gave a positive number. */
  resetsAt?: number;
}

/**
 * What the overview may show of the Codex account, built from scratch from a whitelist: the account type, and for a ChatGPT login the email, the
 * workspace name, the plan, and the two usage windows. No ID, user ID, credit, or other field is ever read into it.
 *
 * - `apiKey`, `amazonBedrock`, `gcp`: a login with no plan limits; no rate limits are asked for.
 * - `other`: an account type this version of Jarbas does not know; nothing more is asked or shown.
 * - `chatgpt`: `limits` is undefined when Codex reported no usable window (or no usage for this account), which is not a failure.
 */
export type CodexAccount =
  | { type: "apiKey" | "amazonBedrock" | "gcp" | "other" }
  | { type: "chatgpt"; email?: string; workspaceName?: string; planType?: string; limits?: { primary?: UsageWindow; secondary?: UsageWindow } };

/** The account types that have no plan limits. Any other type but `chatgpt` is `other`. */
const NO_LIMITS = ["apiKey", "amazonBedrock", "gcp"] as const;

/** A field that is absent, null, or of the wrong type reads as undefined, so one odd field never fails the reply. */
const loose = <T extends z.ZodType>(schema: T) => schema.nullish().catch(undefined);

/** The envelope of `account/read`: `account` must be present (null is no login). Only `type`, `email`, `planType`, and `workspaceName` are read. */
const accountReplySchema = z.object({
  account: z.object({
    type: z.string(),
    email: loose(z.string()),
    planType: loose(z.string()),
    workspaceName: loose(z.string()),
  }).nullable(),
});

/** One window: only these three fields. A window without a usable `usedPercent` is no window. */
const windowSchema = z.object({
  usedPercent: z.number(),
  windowDurationMins: loose(z.number()),
  resetsAt: loose(z.number()),
});

/** The envelope of `account/rateLimits/read`: only `rateLimits.primary` and `rateLimits.secondary` are read. Each window is checked on its own. */
const rateLimitsReplySchema = z.object({
  rateLimits: z.object({ primary: z.unknown().optional(), secondary: z.unknown().optional() }),
});

/**
 * A text that may be shown: trimmed, not empty, no character the terminal could act on (the catalog's `UNSAFE` set), and at most `ACCOUNT_TEXT_MAX`
 * characters. Anything else is left out, never repaired. (`search`, not `test`: `UNSAFE` is a global pattern, and `test` would keep its position.)
 */
export function visibleText(value: string | null | undefined): string | undefined {
  const text = value?.trim();
  if (text === undefined || text === "" || text.length > ACCOUNT_TEXT_MAX || text.search(UNSAFE) !== -1) return undefined;
  return text;
}

/** The plan as it may be shown: visible text, cut to `PLAN_TEXT_MAX`. Upstream's catch-all `unknown` is no plan. */
function planText(value: string | null | undefined): string | undefined {
  const text = visibleText(value);
  if (text === undefined || text === "unknown") return undefined;
  return fit(text, PLAN_TEXT_MAX, false);
}

function whole(value: number | null | undefined, max: number): number | undefined {
  return value !== null && value !== undefined && Number.isInteger(value) && value > 0 && value <= max ? value : undefined;
}

/** One window, built from scratch, or undefined when it is absent or unusable. */
function usageWindow(value: unknown): UsageWindow | undefined {
  const parsed = windowSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { usedPercent, windowDurationMins, resetsAt } = parsed.data;
  const minutes = whole(windowDurationMins, MAX_WINDOW_MINUTES);
  const reset = whole(resetsAt, Number.MAX_SAFE_INTEGER / 1000);
  return {
    usedPercent: Math.min(100, Math.max(0, Math.round(usedPercent))),
    ...(minutes === undefined ? {} : { windowDurationMins: minutes }),
    ...(reset === undefined ? {} : { resetsAt: reset }),
  };
}

/**
 * The rate limits of a ChatGPT login. A reply without a usable window, and upstream's "no usage for this account" error, are `undefined` (not
 * available, not a failure). Any other error, an exit, the deadline, or an unusable envelope throws, and the read fails.
 */
async function readLimits(client: AppServerClient): Promise<{ primary?: UsageWindow; secondary?: UsageWindow } | undefined> {
  let reply: unknown;
  try {
    reply = await client.request("account/rateLimits/read"); // No params, as upstream sends it: the account's default provider.
  } catch (error) {
    if (error instanceof AppServerError && error.code === "E_UNAVAILABLE") return undefined;
    throw error;
  }
  const parsed = rateLimitsReplySchema.safeParse(reply);
  if (!parsed.success) throw new AppServerError("E_PROTOCOL");
  const primary = usageWindow(parsed.data.rateLimits.primary);
  const secondary = usageWindow(parsed.data.rateLimits.secondary);
  if (primary === undefined && secondary === undefined) return undefined;
  return { ...(primary === undefined ? {} : { primary }), ...(secondary === undefined ? {} : { secondary }) };
}

/** The account, from `account/read` and, for a ChatGPT login, `account/rateLimits/read`. No login (`account: null`) and an unusable reply throw. */
async function readAccount(client: AppServerClient): Promise<CodexAccount> {
  await client.initialize(JARBAS_VERSION);
  // `{}`: never `refreshToken: true`, which would ask Codex to refresh the login first.
  const parsed = accountReplySchema.safeParse(await client.request("account/read", {}));
  if (!parsed.success || parsed.data.account === null) throw new AppServerError("E_PROTOCOL");
  const account = parsed.data.account;
  if (account.type !== "chatgpt") return { type: NO_LIMITS.find((type) => type === account.type) ?? "other" };
  const email = visibleText(account.email);
  const workspaceName = visibleText(account.workspaceName);
  const planType = planText(account.planType);
  const limits = await readLimits(client);
  return {
    type: "chatgpt",
    ...(email === undefined ? {} : { email }),
    ...(workspaceName === undefined ? {} : { workspaceName }),
    ...(planType === undefined ? {} : { planType }),
    ...(limits === undefined ? {} : { limits }),
  };
}

/**
 * Asks `codex app-server` (the same client, arguments, deadline, and stop rules as the lister) for the account and its usage limits: `account/read`,
 * then `account/rateLimits/read` for a ChatGPT login. No other method is called. Resolves with a whitelisted copy that lives only in memory; rejects
 * with a fixed error (`AppServerError` or `ProviderUnavailableError`) when anything goes wrong. Aborting `options.signal` stops the child at once.
 */
export function readCodexAccount(options: AppServerOptions): Promise<CodexAccount> {
  return withAppServer(options, readAccount);
}
