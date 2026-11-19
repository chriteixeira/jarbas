import path from "node:path";
import { z } from "zod";
import { visibleText } from "../catalog/catalog.js";
import { mutatePrivateFile, readPrivateFile } from "../storage/private-file.js";

const absolutePath = z.string().min(1)
  .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), "control characters are not allowed")
  .refine(path.isAbsolute, "path must be absolute");

export const discoveryConfigSchema = z.object({
  consent: z.enum(["granted", "declined"]).optional(),
  consentAt: z.iso.datetime().optional(),
  syncMode: z.enum(["auto", "manual"]),
  include: z.array(absolutePath),
  exclude: z.array(absolutePath),
}).strict();

export const configSchema = z.object({
  version: z.literal(1),
  discovery: discoveryConfigSchema,
}).strict();

export type Config = z.infer<typeof configSchema>;
export type DiscoveryConfig = z.infer<typeof discoveryConfigSchema>;

export function defaultConfig(): Config {
  return { version: 1, discovery: { syncMode: "auto", include: [], exclude: [] } };
}

export interface ConfigDeps {
  now?: () => Date;
  /** Directory that a relative config path resolves against (default: process.cwd()). */
  cwd?: string;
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
      return configSchema.parse(JSON.parse(text));
    } catch (error) {
      throw new Error(`Cannot read config ${this.file}: invalid or unsupported config; file left unchanged`, { cause: error });
    }
  }

  async read(): Promise<Config> {
    return this.parse(await readPrivateFile(this.file, "Config"));
  }

  /**
   * Applies `change` to the stored config under the lock. Returns the resulting config.
   * `change` returns false when it altered nothing, and then nothing is written, not even a lock.
   */
  async update(change: (discovery: DiscoveryConfig, now: string) => boolean): Promise<Config> {
    const now = (): string => (this.deps.now?.() ?? new Date()).toISOString();
    const preview = await this.read();
    if (!change(preview.discovery, now())) return preview;
    return mutatePrivateFile(this.file, "Config", (text) => {
      const config = this.parse(text);
      if (!change(config.discovery, now())) return { result: config };
      configSchema.parse(config);
      return { result: config, next: `${JSON.stringify(config, null, 2)}\n` };
    });
  }
}
