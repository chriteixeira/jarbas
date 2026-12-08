import { z } from "zod";
import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { providerStatus } from "../providers/status.js";

/** What Jarbas may do besides starting a CLI to show its version: the features of the Setup screen. A saved setup that lacks a feature reads as having it unchecked. */
export const FEATURES = ["sync", "mcp", "skills", "running"] as const;
export type Feature = (typeof FEATURES)[number];

const unique = <T>(items: readonly T[]): boolean => new Set(items).size === items.length;

/**
 * The one block of choices: whether the Setup screen (or a `jarbas config cli|feature` command) saved a choice, the CLIs and the
 * features that are checked, and when it was saved.
 * Nothing runs until `saved` is true (see `allows`).
 */
export const setupSchema = z.object({
  saved: z.boolean(),
  clis: z.array(providerSchema).refine(unique, "clis must not repeat"),
  features: z.array(z.enum(FEATURES)).refine(unique, "features must not repeat"),
  savedAt: z.iso.datetime().optional(),
}).strict();

export type Setup = z.infer<typeof setupSchema>;

/** What the Setup screen edits and saves: the checked CLIs and features. */
export interface SetupChoice {
  clis: Provider[];
  features: Feature[];
}

/**
 * What the Setup screen edits: the choice plus "Sync on start", which is the sync mode of the discovery settings (`auto` is checked), and "Check
 * for updates" (the config's `checkUpdates`). Neither is a feature. Only the screen and the TUI's save carry them; the saved setup block and
 * `allows` never see them.
 */
export interface SetupDraft extends SetupChoice {
  syncOnStart: boolean;
  checkUpdates: boolean;
}

export function defaultSetup(): Setup {
  return { saved: false, clis: [], features: [] };
}

/**
 * What a program can be asked to do: list sessions (`sync`), have its MCP config read (`mcp`), have its skill folders listed (`skills`), say which of
 * its sessions run right now (`running`, Claude Code only, in the terminal UI only), or be started once with `--version` (`version`).
 */
export type Action = Feature | "version";

/**
 * The one rule: an action runs only when the setup was saved, its CLI is checked, and its feature is checked. The version check
 * needs the CLI only. Every reader of what Jarbas may do goes through this function. Opening a session is not an action of the
 * setup: it is never gated by it.
 */
export function allows(setup: Setup, action: Action, provider: Provider): boolean {
  if (!setup.saved || !setup.clis.includes(provider)) return false;
  return action === "version" || setup.features.includes(action);
}

/** The providers, of `providers`, for which `action` is allowed, in the order given. */
export function allowedProviders(setup: Setup, action: Action, providers: readonly Provider[]): Provider[] {
  return providers.filter((provider) => allows(setup, action, provider));
}

/** The setup after a save from the Setup screen: the choice, marked saved, with the time. Always a change (the time moves). */
export function savedSetup(choice: SetupChoice, now: string): Setup {
  return { saved: true, clis: [...choice.clis], features: [...choice.features], savedAt: now };
}

/** `list` with `item` present (`on`) or absent, or undefined when it already is. */
function withItem<T>(list: readonly T[], item: T, on: boolean): T[] | undefined {
  if (list.includes(item) === on) return undefined;
  return on ? [...list, item] : list.filter((other) => other !== item);
}

/**
 * The setup after `jarbas config cli <name> on|off`. A first command saves the setup with only what was named: the defaults of the
 * Setup screen are a pre-check for a person, not a choice for a script. Undefined when a saved setup already has that answer.
 */
export function withCli(setup: Setup, cli: Provider, on: boolean, now: string): Setup | undefined {
  const clis = withItem(setup.clis, cli, on);
  if (clis === undefined && setup.saved) return undefined;
  return savedSetup({ clis: clis ?? setup.clis, features: setup.features }, now);
}

/** The same for `jarbas config feature <name> on|off`. */
export function withFeature(setup: Setup, feature: Feature, on: boolean, now: string): Setup | undefined {
  const features = withItem(setup.features, feature, on);
  if (features === undefined && setup.saved) return undefined;
  return savedSetup({ clis: setup.clis, features: features ?? setup.features }, now);
}

/**
 * What the Setup screen starts with when nothing was saved: the CLIs that were found and are stable, Read sessions, and Show running sessions. An
 * experimental CLI and the other Read features start unchecked: reading files and starting an unproven program are things the user turns on. A
 * saved setup from an earlier version has no `running` and so reads as having it unchecked.
 */
export function defaultChoice(found: ReadonlySet<Provider>): SetupChoice {
  return { clis: providerSchema.options.filter((provider) => found.has(provider) && providerStatus(provider) === "stable"), features: ["sync", "running"] };
}
