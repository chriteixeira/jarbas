import path from "node:path";
import { z } from "zod";
import { visibleText } from "../catalog/catalog.js";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";
import { defaultSetup, setupSchema } from "./setup.js";

const absolutePath = z.string().min(1)
  .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed")
  .refine(path.isAbsolute, "path must be absolute");

const filters = { syncMode: z.enum(["auto", "manual"]), include: z.array(absolutePath), exclude: z.array(absolutePath) };

export const discoveryConfigSchema = z.object(filters).strict();

export const configSchema = z.object({
  version: z.literal(3),
  discovery: discoveryConfigSchema,
  setup: setupSchema,
}).strict();

/**
 * The formats before the setup block (versions 1 and 2) held per-provider consents. There are no users of them, so they are not read
 * or migrated: such a file counts as "not set up", and the first save of the Setup screen replaces it. Only the version is looked at.
 */
const oldFormatSchema = z.object({ version: z.union([z.literal(1), z.literal(2)]) }).loose();

export type Config = z.infer<typeof configSchema>;
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;

export function defaultConfig(): Config {
  return { version: 3, discovery: { syncMode: "auto", include: [], exclude: [] }, setup: defaultSetup() };
}

function parseConfig(value: unknown): Config {
  return oldFormatSchema.safeParse(value).success ? defaultConfig() : configSchema.parse(value);
}

export interface ConfigDeps {
  now?: () => Date;
  /** Directory that a relative config path resolves against (default: process.cwd()). */
  cwd?: string;
  /** Set only when the file is the default one: the data directory Mirante owns, which a write tightens to 0700. */
  managedDirectory?: string;
}

/** Local settings: the setup (what Mirante may do) and the discovery filters. Reading never creates the file. */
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
