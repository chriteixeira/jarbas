import path from "node:path";
import { z } from "zod";
import { visibleText } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";

const absolutePath = z.string().min(1)
  .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed")
  .refine(path.isAbsolute, "path must be absolute");

const consentValue = z.enum(["granted", "declined"]);
const providerConsentSchema = z.object({
  consent: consentValue,
  consentAt: z.iso.datetime().optional(),
}).strict();

const providersSchema = z.object({
  "claude-code": providerConsentSchema.optional(),
  codex: providerConsentSchema.optional(),
  opencode: providerConsentSchema.optional(),
}).strict();

const filters = { syncMode: z.enum(["auto", "manual"]), include: z.array(absolutePath), exclude: z.array(absolutePath) };

export const discoveryConfigSchema = z.object({ ...filters, providers: providersSchema }).strict();

/**
 * The one overall answer for reading the MCP config files of the native CLIs (the MCP servers screen). Stored next to `discovery`, not in it:
 * it is not a provider's answer. Optional, so every older version 2 file is still valid and no version bump is needed.
 */
const inventoryConsentSchema = z.object({
  consent: consentValue,
  consentAt: z.iso.datetime().optional(),
}).strict();

export const configSchema = z.object({
  version: z.literal(2),
  discovery: discoveryConfigSchema,
  inventory: inventoryConsentSchema.optional(),
}).strict();

/** Version 1 held one consent answer, which only ever covered Claude Code. Read only, never written. */
const configV1Schema = z.object({
  version: z.literal(1),
  discovery: z.object({ consent: consentValue.optional(), consentAt: z.iso.datetime().optional(), ...filters }).strict(),
}).strict();

export type Config = z.infer<typeof configSchema>;
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;
export type ProviderConsent = z.infer<typeof providerConsentSchema>["consent"];

export function defaultConfig(): Config {
  return { version: 2, discovery: { syncMode: "auto", include: [], exclude: [], providers: {} } };
}

function migrateV1(old: z.infer<typeof configV1Schema>): Config {
  const { consent, consentAt, ...rest } = old.discovery;
  const providers: DiscoveryConfig["providers"] = consent !== undefined
    ? { "claude-code": { consent, ...(consentAt !== undefined ? { consentAt } : {}) } } : {};
  return { version: 2, discovery: { ...rest, providers } };
}

/** The stored answer for a provider, or undefined when it was never asked. */
export function consentOf(discovery: DiscoveryConfig, provider: Provider): ProviderConsent | undefined {
  return discovery.providers[provider]?.consent;
}

/** Stores an answer. Returns false, changing nothing, when the provider already has that answer. */
export function setConsent(discovery: DiscoveryConfig, provider: Provider, consent: ProviderConsent, now: string): boolean {
  if (consentOf(discovery, provider) === consent) return false;
  discovery.providers[provider] = { consent, consentAt: now };
  return true;
}

/** The stored answer for reading the MCP config files, or undefined when it was never asked. */
export function inventoryConsentOf(config: Config): ProviderConsent | undefined {
  return config.inventory?.consent;
}

/** Stores the inventory answer. Returns false, changing nothing, when it already has that answer. */
export function setInventoryConsent(config: Config, consent: ProviderConsent, now: string): boolean {
  if (inventoryConsentOf(config) === consent) return false;
  config.inventory = { consent, consentAt: now };
  return true;
}

function parseConfig(value: unknown): Config {
  const old = configV1Schema.safeParse(value);
  return old.success ? migrateV1(old.data) : configSchema.parse(value);
}

export interface ConfigDeps {
  now?: () => Date;
  /** Directory that a relative config path resolves against (default: process.cwd()). */
  cwd?: string;
  /** Set only when the file is the default one: the data directory Mirante owns, which a write tightens to 0700. */
  managedDirectory?: string;
}

/** Local settings for discovery. Reading never creates the file. */
export class ConfigStore {
  readonly file: string;
  constructor(file: string, private readonly deps: ConfigDeps = {}) {
    visibleText.min(1).parse(file);
    this.file = path.resolve(deps.cwd ?? process.cwd(), file);
  }

  private parse(text: string | undefined): Config {
    if (text === undefined) return defaultConfig();
    try {
      return parseConfig(JSON.parse(text));
    } catch (error) {
      throw new Error(`Cannot read config ${this.file}: invalid or unsupported config; file left unchanged`, { cause: error });
    }
  }

  async read(): Promise<Config> {
    return this.parse(await readPrivateFile(this.file, "Config"));
  }

  /**
   * Applies `change` to the stored discovery settings under the lock. Returns the resulting config.
   * `change` returns false when it altered nothing, and then nothing is written, not even a lock.
   */
  async update(change: (discovery: DiscoveryConfig, now: string) => boolean): Promise<Config> {
    return this.updateConfig((config, now) => change(config.discovery, now));
  }

  /** Like `update`, for a change that touches more than the discovery settings (the inventory answer). */
  async updateConfig(change: (config: Config, now: string) => boolean): Promise<Config> {
    const now = (): string => (this.deps.now?.() ?? new Date()).toISOString();
    const preview = await this.read();
    if (!change(preview, now())) return preview;
    return mutatePrivateFile(this.file, "Config", (text) => {
      const config = this.parse(text);
      if (!change(config, now())) return { result: config };
      configSchema.parse(config);
      return { result: config, next: `${JSON.stringify(config, null, 2)}\n` };
    }, { managedDirectory: this.deps.managedDirectory });
  }
}
