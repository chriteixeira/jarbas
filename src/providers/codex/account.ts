import { z } from "zod";
import { JARBAS_VERSION } from "../../version.js";
import { planText, usedPercent, visibleText } from "../account.js";
import type { Account, AccountKind, UsageWindow } from "../account.js";
import { AppServerError, withAppServer } from "./app-server.js";
import type { AppServerClient, AppServerOptions } from "./app-server.js";

/** The longest usage window that is named by its length (one year). A longer one, or a length that is not whole hours, gets the generic label. */
export const MAX_WINDOW_MINUTES = 366 * 24 * 60;

/** The Codex account types that have no plan limits, and the kind each is shown as. Any other type but `chatgpt` is `other`. */
const NO_LIMITS: Readonly<Record<string, AccountKind>> = { apiKey: "apiKey", amazonBedrock: "amazonBedrock", gcp: "googleCloud" };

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

function whole(value: number | null | undefined, max: number): number | undefined {
  return value !== null && value !== undefined && Number.isInteger(value) && value > 0 && value <= max ? value : undefined;
}

/** One window, built from scratch, or undefined when it is absent or unusable. */
function usageWindow(value: unknown): UsageWindow | undefined {
  const parsed = windowSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { windowDurationMins, resetsAt } = parsed.data;
  const minutes = whole(windowDurationMins, MAX_WINDOW_MINUTES);
  const reset = whole(resetsAt, Number.MAX_SAFE_INTEGER / 1000);
  return {
    usedPercent: usedPercent(parsed.data.usedPercent),
    ...(minutes === undefined ? {} : { windowDurationMins: minutes }),
    ...(reset === undefined ? {} : { resetsAt: reset }),
  };
}

/**
 * The rate limits of a ChatGPT login. A reply without a usable window, and upstream's "no usage for this account" error, are `undefined` (not
 * available, not a failure). Any other error, an exit, the deadline, or an unusable envelope throws, and the read fails.
 */
async function readLimits(client: AppServerClient): Promise<UsageWindow[] | undefined> {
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
  const windows = [primary, secondary].filter((window) => window !== undefined);
  return windows.length === 0 ? undefined : windows;
}

/** The account, from `account/read` and, for a ChatGPT login, `account/rateLimits/read`. No login (`account: null`) and an unusable reply throw. */
async function readAccount(client: AppServerClient): Promise<Account> {
  await client.initialize(JARBAS_VERSION);
  // `{}`: never `refreshToken: true`, which would ask Codex to refresh the login first.
  const parsed = accountReplySchema.safeParse(await client.request("account/read", {}));
  if (!parsed.success || parsed.data.account === null) throw new AppServerError("E_PROTOCOL");
  const account = parsed.data.account;
  if (account.type !== "chatgpt") {
    const kind = Object.hasOwn(NO_LIMITS, account.type) ? NO_LIMITS[account.type] : undefined;
    return kind === undefined ? { type: "other" } : { type: "kind", kind };
  }
  const email = visibleText(account.email);
  const organization = visibleText(account.workspaceName);
  const plan = planText(account.planType);
  const limits = await readLimits(client);
  return {
    type: "subscription",
    service: "chatgpt",
    ...(email === undefined ? {} : { email }),
    ...(organization === undefined ? {} : { organization }),
    ...(plan === undefined ? {} : { plan }),
    ...(limits === undefined ? {} : { limits }),
  };
}

/**
 * Asks `codex app-server` (the same client, arguments, deadline, and stop rules as the lister) for the account and its usage limits: `account/read`,
 * then `account/rateLimits/read` for a ChatGPT login. No other method is called. Resolves with a whitelisted copy that lives only in memory; rejects
 * with a fixed error (`AppServerError` or `ProviderUnavailableError`) when anything goes wrong. Aborting `options.signal` stops the child at once.
 */
export function readCodexAccount(options: AppServerOptions): Promise<Account> {
  return withAppServer(options, readAccount);
}
