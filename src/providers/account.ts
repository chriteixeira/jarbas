import type { Provider } from "../catalog/catalog.js";
import { UNSAFE, fit } from "../text.js";

/** The CLIs whose account, plan, and usage limits an overview can show, in the provider order. Each has its own reader. */
export const ACCOUNT_PROVIDERS = ["claude-code", "codex"] as const satisfies readonly Provider[];
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];

/** Whether `provider` has an account reader. */
export const hasAccountReader = (provider: Provider): provider is AccountProvider => (ACCOUNT_PROVIDERS as readonly Provider[]).includes(provider);

/** The longest email or organisation name that is kept, in characters. A longer one is left out, never cut: a cut address would be a wrong one. */
export const ACCOUNT_TEXT_MAX = 80;
/** The longest plan name that is kept, in terminal cells. A longer one is cut and ends in an ellipsis. */
export const PLAN_TEXT_MAX = 24;

/** A login with no plan limits that Jarbas names with a fixed text. */
export type AccountKind = "apiKey" | "amazonBedrock" | "googleCloud" | "googleVertex";

/** The model a usage window is for, when it counts one model only (Claude Code's weekly Opus and Sonnet windows). A fixed key, never provider text. */
export type LimitModel = "opus" | "sonnet";

/** One usage limit window: how much of it is used, how long it is, when it resets, and the model it counts. Nothing else of the window is kept. */
export interface UsageWindow {
  /** The share used, rounded and clamped to 0..100. */
  usedPercent: number;
  /** The window's length in minutes, when known (a whole positive number). */
  windowDurationMins?: number;
  /** When the window resets, in Unix seconds, when known (a positive number). */
  resetsAt?: number;
  /** Set when the window counts one model only. */
  model?: LimitModel;
}

/** The subscription service of a login with plan limits, for the Account value when no email or organisation may be shown. */
export type AccountService = "chatgpt" | "claude";

/**
 * What an overview may show of a CLI's account, whichever reader produced it. Each reader builds it from scratch from a whitelist: no ID, token,
 * credit, or other field of the provider's reply is ever read into it, and every text passed `visibleText` (the plan `planText`).
 *
 * - `kind`: a login with no plan limits that Jarbas names (API key, a cloud provider). No limit is asked for or shown.
 * - `other`: a login Jarbas cannot name with a fixed text; only the email is shown, when there is one that may be shown.
 * - `subscription`: a login with a plan. `limits` is undefined when the provider reported no usable window, which is not a failure.
 */
export type Account =
  | { type: "kind"; kind: AccountKind }
  | { type: "other"; email?: string }
  | { type: "subscription"; service: AccountService; email?: string; organization?: string; plan?: string; limits?: UsageWindow[] };

/**
 * A text that may be shown: trimmed, not empty, no character the terminal could act on (the catalog's `UNSAFE` set), and at most `ACCOUNT_TEXT_MAX`
 * characters. Anything else is left out, never repaired. (`search`, not `test`: `UNSAFE` is a global pattern, and `test` would keep its position.)
 */
export function visibleText(value: string | null | undefined): string | undefined {
  const text = value?.trim();
  if (text === undefined || text === "" || text.length > ACCOUNT_TEXT_MAX || text.search(UNSAFE) !== -1) return undefined;
  return text;
}

/** The plan as it may be shown: visible text, cut to `PLAN_TEXT_MAX`. The catch-all `unknown` is no plan. */
export function planText(value: string | null | undefined): string | undefined {
  const text = visibleText(value);
  if (text === undefined || text === "unknown") return undefined;
  return fit(text, PLAN_TEXT_MAX, false);
}

/** The share used as it is kept: rounded and clamped to 0..100. */
export const usedPercent = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));
