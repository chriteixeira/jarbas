import { z } from "zod";
import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { providerStatus } from "../providers/status.js";

/**
 * What Jarbas may do besides starting a CLI to show its version: the features of the Setup screen. A saved setup that lacks a feature reads as
 * having it unchecked, unless the setup was never offered it (`isChecked`).
 */
export const FEATURES = ["sync", "mcp", "skills", "running", "limits"] as const;
export type Feature = (typeof FEATURES)[number];

/** Every option of the Setup screen's Options panel: the features, then Sync on start and Check for updates, which are not features. */
export const OPTIONS = [...FEATURES, "syncOnStart", "checkUpdates"] as const;
export type SetupOption = (typeof OPTIONS)[number];

/**
 * What each option is for a saved setup that was never offered it (an update added the option after the save). A new option must choose here, and
 * the choice goes in the changelog and the privacy page. The four options of 0.0.1 are never "not offered" (`OFFERED_BY_0_0_1`), so their value
 * here is never used: false keeps "absent is off" for them. Sync on start is `discovery.syncMode`, which is always stored.
 */
export const DEFAULT_WHEN_NOT_OFFERED: Record<SetupOption, boolean> = {
  sync: false,
  mcp: false,
  skills: false,
  running: true,
  limits: true,
  syncOnStart: false,
  checkUpdates: true,
};

/** What 0.0.1 offered. A saved setup with no `offered` list was saved by it (or by an unpublished build before the list). */
const OFFERED_BY_0_0_1: readonly SetupOption[] = ["sync", "mcp", "skills", "syncOnStart"];

const unique = <T>(items: readonly T[]): boolean => new Set(items).size === items.length;

/**
 * A list of names a newer version may extend: each item must be a string and none may repeat, but a name this version does not know
 * is dropped from what the program sees instead of failing the file (the config store keeps it on a save).
 */
export function extensibleList<T extends string>(known: readonly T[], name: string) {
  const isKnown = (item: string): item is T => (known as readonly string[]).includes(item);
  return z.array(z.string()).refine(unique, `${name} must not repeat`).transform((items) => items.filter(isKnown));
}

/**
 * The one block of choices: whether the Setup screen (or a `jarbas config cli|feature` command) saved a choice, the CLIs and the
 * features that are checked, and when it was saved.
 * Nothing runs until `saved` is true (see `allows`).
 * A key, CLI, or feature written by a newer version is ignored, not an error: the object is not strict and the lists drop unknown names.
 */
export const setupSchema = z.object({
  saved: z.boolean(),
  clis: extensibleList(providerSchema.options, "clis"),
  features: extensibleList(FEATURES, "features"),
  /** The options the Setup screen (or a `jarbas config` command) had answered when it saved, so a later version can tell "unchecked" from "never offered". */
  offered: extensibleList(OPTIONS, "offered").optional(),
  savedAt: z.iso.datetime().optional(),
});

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

function offeredOf(setup: Pick<Setup, "offered">): readonly SetupOption[] {
  return setup.offered ?? OFFERED_BY_0_0_1;
}

/**
 * The one place that decides whether an option is checked: its stored answer (`explicit`), else unchecked when the saved setup was offered it,
 * else its `DEFAULT_WHEN_NOT_OFFERED`. Before the first save only the stored answer counts (and `allows` allows nothing then anyway).
 */
export function isChecked(setup: Pick<Setup, "saved" | "offered">, option: SetupOption, explicit: boolean | undefined): boolean {
  if (explicit !== undefined) return explicit;
  return setup.saved && !offeredOf(setup).includes(option) && DEFAULT_WHEN_NOT_OFFERED[option];
}

/** The features that count as checked: the stored ones, in their order, then those the saved setup was never offered that start checked. */
export function effectiveFeatures(setup: Setup): Feature[] {
  const inferred = FEATURES.filter((feature) => !setup.features.includes(feature) && isChecked(setup, feature, undefined));
  return [...setup.features, ...inferred];
}

/** What decides which options are new for a saved setup: the setup, the stored "Check for updates", and the options Home already named once. */
export interface NewOptionsInput {
  setup: Setup;
  checkUpdates?: boolean;
  announced?: readonly SetupOption[];
}

const isFeature = (option: SetupOption): option is Feature => (FEATURES as readonly string[]).includes(option);

/** Whether an option not a feature has a stored answer. Sync on start is always stored (`discovery.syncMode`). */
const STORED_ANSWER: Record<Exclude<SetupOption, Feature>, (input: NewOptionsInput) => boolean> = {
  syncOnStart: () => true,
  checkUpdates: (input) => input.checkUpdates !== undefined,
};

/** Whether `option` has an answer of its own: a checked feature is in `features` (an unchecked one is only absent), the others as `STORED_ANSWER` says. */
function hasStoredAnswer(input: NewOptionsInput, option: SetupOption): boolean {
  return isFeature(option) ? input.setup.features.includes(option) : STORED_ANSWER[option](input);
}

/**
 * The options an update added that count as checked for this saved setup only by their default (never offered, no answer of their own), and that Home
 * has not named yet, in `OPTIONS` order. Empty before the first save (the Setup screen shows every option then) and for an option whose default is off.
 */
export function newOptions(input: NewOptionsInput): SetupOption[] {
  const announced = input.announced ?? [];
  return OPTIONS.filter((option) => !hasStoredAnswer(input, option) && isChecked(input.setup, option, undefined) && !announced.includes(option));
}

/** The announced list with `options` added after the ones it has, or undefined when it already holds them all (nothing to write). */
export function withAnnounced(announced: readonly SetupOption[] | undefined, options: readonly SetupOption[]): SetupOption[] | undefined {
  const known = announced ?? [];
  const added = options.filter((option, index) => !known.includes(option) && options.indexOf(option) === index);
  return added.length === 0 ? undefined : [...known, ...added];
}

/** Whether "Check for updates" counts as checked: the stored `checkUpdates`, else as `isChecked` decides. */
export function effectiveCheckUpdates(config: { setup: Pick<Setup, "saved" | "offered">; checkUpdates?: boolean }): boolean {
  return isChecked(config.setup, "checkUpdates", config.checkUpdates);
}

/** A choice the Setup screen holds as a saved setup: every option of it is answered, so nothing is inferred. Undefined is "nothing saved". */
export function choiceSetup(choice: SetupChoice | undefined): Setup {
  return choice === undefined ? defaultSetup() : { saved: true, clis: choice.clis, features: choice.features, offered: [...OPTIONS] };
}

/**
 * What a program can be asked to do: list sessions (`sync`), have its MCP config read (`mcp`), have its skill folders listed (`skills`), say which of
 * its sessions run right now (`running`, Claude Code only, in the terminal UI only), be started once with `--version` (`version`), be asked for its
 * account, plan, and usage limits when the terminal UI starts, on `r`, after a Setup save, and after a session (`limits`, Claude Code and Codex), or be asked for them
 * when its overview opens with nothing read yet, or on `r` there (`account`, Claude Code and Codex).
 */
export type Action = Feature | "version" | "account";

/**
 * The one rule: an action runs only when the setup was saved, its CLI is checked, and its feature is checked. The version check
 * and the overview's account read (`account`) need the CLI only; the read of every CLI's limits (`limits`) needs the CLI and Show usage limits. Every reader of what Jarbas may do goes through this function. Opening a session is not an action of the
 * setup: it is never gated by it.
 */
export function allows(setup: Setup, action: Action, provider: Provider): boolean {
  if (!setup.saved || !setup.clis.includes(provider)) return false;
  return action === "version" || action === "account" || effectiveFeatures(setup).includes(action);
}

/** The providers, of `providers`, for which `action` is allowed, in the order given. */
export function allowedProviders(setup: Setup, action: Action, providers: readonly Provider[]): Provider[] {
  return providers.filter((provider) => allows(setup, action, provider));
}

/** The choice, marked saved, with the time and the `offered` list (none when undefined). */
function setupWith(choice: SetupChoice, now: string, offered: readonly SetupOption[] | undefined): Setup {
  return { saved: true, clis: [...choice.clis], features: [...choice.features], ...(offered === undefined ? {} : { offered: [...offered] }), savedAt: now };
}

/** The setup after a save from the Setup screen: the choice, marked saved, with the time, and every option offered (the screen shows them all). Always a change (the time moves). */
export function savedSetup(choice: SetupChoice, now: string): Setup {
  return setupWith(choice, now, OPTIONS);
}

/** `list` with `item` present (`on`) or absent, or undefined when it already is. */
function withItem<T>(list: readonly T[], item: T, on: boolean): T[] | undefined {
  if (list.includes(item) === on) return undefined;
  return on ? [...list, item] : list.filter((other) => other !== item);
}

/**
 * The setup after `jarbas config cli <name> on|off`. A first command saves the setup with only what was named: the defaults of the
 * Setup screen are a pre-check for a person, not a choice for a script, so every option counts as answered (unchecked) and nothing is inferred.
 * A later one keeps the `offered` list as it is. Undefined when a saved setup already has that answer.
 */
export function withCli(setup: Setup, cli: Provider, on: boolean, now: string): Setup | undefined {
  const clis = withItem(setup.clis, cli, on);
  if (clis === undefined && setup.saved) return undefined;
  return setupWith({ clis: clis ?? setup.clis, features: setup.features }, now, setup.saved ? setup.offered : OPTIONS);
}

/**
 * The same for `jarbas config feature <name> on|off`, which also marks that feature as offered, so its answer is stored and never inferred.
 * Undefined when a saved setup already has that answer and was offered the feature.
 */
export function withFeature(setup: Setup, feature: Feature, on: boolean, now: string): Setup | undefined {
  if (!setup.saved) return savedSetup({ clis: setup.clis, features: withItem(setup.features, feature, on) ?? setup.features }, now);
  const offered = offeredOf(setup);
  if (effectiveFeatures(setup).includes(feature) === on && offered.includes(feature)) return undefined;
  const features = withItem(setup.features, feature, on) ?? setup.features;
  return setupWith({ clis: setup.clis, features }, now, offered.includes(feature) ? offered : [...offered, feature]);
}

/**
 * What the Setup screen starts with when nothing was saved: the CLIs that were found and are stable, Read sessions, Show running sessions, and Show
 * usage limits. An experimental CLI and the other Read features start unchecked: reading files and starting an unproven program are things the user
 * turns on. A saved setup that was never offered Show running sessions or Show usage limits reads it as checked (`DEFAULT_WHEN_NOT_OFFERED`).
 */
export function defaultChoice(found: ReadonlySet<Provider>): SetupChoice {
  return { clis: providerSchema.options.filter((provider) => found.has(provider) && providerStatus(provider) === "stable"), features: ["sync", "running", "limits"] };
}
