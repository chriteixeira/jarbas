import path from "node:path";
import { z } from "zod";
import { visibleText } from "../catalog/catalog.js";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";
import { defaultSetup, setupSchema } from "./setup.js";

const absolutePath = z.string().min(1)
  .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed")
  .refine(path.isAbsolute, "path must be absolute");

const filters = { syncMode: z.enum(["auto", "manual"]), include: z.array(absolutePath), exclude: z.array(absolutePath) };

const discoveryConfigSchema = z.object(filters).strict();

const configSchema = z.object({
  version: z.literal(3),
  discovery: discoveryConfigSchema,
  setup: setupSchema,
  /**
   * "Check for updates" of the Setup screen: whether the terminal UI may ask the npm registry for Jarbas's newest version. Like Sync on start it is
   * not a feature and not part of the setup block. Absent (a config saved by an earlier version, or never saved) reads as unchecked.
   */
  checkUpdates: z.boolean().optional(),
}).strict();

/**
 * Versions 1 and 2 (the formats before the setup block) have no users, so they are not read or migrated: such a file counts
 * as "not set up", and the first save of the Setup screen replaces it. Only the version is looked at.
 */
const oldFormatSchema = z.object({ version: z.union([z.literal(1), z.literal(2)]) }).loose();

type Config = z.infer<typeof configSchema>;
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;
export type SyncMode = DiscoveryConfig["syncMode"];

/** The Setup screen's "Sync on start" box is `discovery.syncMode`: checked is `auto`, unchecked is `manual`. It is not a feature and not part of the setup block. */
export function syncModeFor(syncOnStart: boolean): SyncMode {
  return syncOnStart ? "auto" : "manual";
}

export function syncsOnStart(mode: SyncMode): boolean {
  return mode === "auto";
}

/**
 * What the Setup screen's "Check for updates" box shows: the stored answer, else checked on the first start (nothing saved yet, as the screen's
 * other defaults) and unchecked for a setup saved by an earlier version, which never said yes.
 */
export function checkUpdatesShown(saved: boolean, stored: boolean | undefined): boolean {
  return stored ?? !saved;
}

export function defaultConfig(): Config {
  return { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: defaultSetup() };
}

function parseConfig(value: unknown): Config {
  return oldFormatSchema.safeParse(value).success ? defaultConfig() : configSchema.parse(value);
}

interface ConfigDeps {
  now?: () => Date;
  /** Directory that a relative config path resolves against (default: process.cwd()). */
  cwd?: string;
  /** Set only when the file is the default one: the data directory Jarbas owns, which a write tightens to 0700. */
  managedDirectory?: string;
}

/** Local settings: the setup (what Jarbas may do) and the discovery filters. Reading never creates the file. */
export class ConfigStore {
  readonly file: string;
  constructor(file: string, private readonly deps: ConfigDeps = {}) {
    visibleText.min(1).parse(file);
    this.file = path.resolve(deps.cwd ?? process.cwd(), file);
  }

  /** The data directory Jarbas owns when this is the default config file, else undefined. A file written next to the config (the update file) passes it on. */
  get managedDirectory(): string | undefined {
    return this.deps.managedDirectory;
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

  /** Like `update`, for a change that touches more than the discovery settings (the setup). */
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
