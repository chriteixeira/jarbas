import path from "node:path";
import { Argument } from "commander";
import type { Command } from "commander";
import { projectPathSchema, providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { setConsent, setInventoryConsent } from "../config/config.js";
import type { DiscoveryConfig } from "../config/config.js";
import { canonicalIfExists } from "../storage/paths.js";
import { errorMessage } from "./context.js";
import type { CliContext } from "./context.js";

type Filter = "include" | "exclude";

async function setFilter(context: CliContext, command: Command, filter: Filter, action: string, input: string): Promise<void> {
  // Stored absolute, and as the real path when the directory exists so that it matches discovered projects.
  const resolved = projectPathSchema.parse(path.resolve(context.cwd, input));
  const canonical = await canonicalIfExists(resolved);
  const change = (discovery: DiscoveryConfig): boolean => {
    const present = discovery[filter].includes(canonical);
    if (action === "add") {
      if (present) return false;
      discovery[filter].push(canonical);
      return true;
    }
    const remaining = discovery[filter].filter((item) => item !== canonical && item !== resolved);
    if (remaining.length === discovery[filter].length) return false;
    discovery[filter] = remaining;
    return true;
  };
  const config = await context.config(command).update(change);
  context.write(`${filter}: ${JSON.stringify(config.discovery[filter])}\n`);
}

/** Deletes the discovered entries of `providers`, after consent was revoked. If that fails, the error says what stayed as it was. */
async function purge(context: CliContext, command: Command, providers: readonly Provider[]): Promise<void> {
  let removed: number;
  try {
    removed = await context.catalog(command).removeDiscovered(providers);
  } catch (error) {
    throw new Error(`Consent was revoked, but the purge failed and the catalog entries were kept: ${errorMessage(error)}`, { cause: error });
  }
  context.write(`Purged ${removed} discovered catalog ${removed === 1 ? "entry" : "entries"}.\n`);
}

export function registerConfig(program: Command, context: CliContext): void {
  const config = program.command("config").description("Show or change discovery settings in the config file.");

  config.command("show").description("Print the effective config as JSON. Does not create the file.")
    .action(context.action(async (_opts: unknown, command: Command) => {
      context.write(`${JSON.stringify(await context.config(command).read(), null, 2)}\n`);
    }));

  config.command("sync-mode").description("Set whether `mirante list` syncs first (auto) or not (manual).")
    .addArgument(new Argument("<mode>").choices(["auto", "manual"]))
    .action(context.action(async (mode: "auto" | "manual", _opts: unknown, command: Command) => {
      await context.config(command).update((discovery) => {
        if (discovery.syncMode === mode) return false;
        discovery.syncMode = mode;
        return true;
      });
      context.write(`syncMode: ${mode}\n`);
    }));

  for (const filter of ["include", "exclude"] as const) {
    config.command(filter).description(`Add or remove a project path from the ${filter} list. Paths are stored absolute.`)
      .addArgument(new Argument("<action>").choices(["add", "remove"]))
      .argument("<path>", "directory, relative to invocation directory")
      .action(context.action(async (action: string, input: string, _opts: unknown, command: Command) => {
        await setFilter(context, command, filter, action, input);
      }));
  }

  config.command("consent").description("Grant or revoke consent to read a provider's session metadata. Without a provider it applies to all. The MCP servers screen's config file reads have their own answer: see inventory-consent.")
    .addArgument(new Argument("<action>").choices(["grant", "revoke"]))
    .addArgument(new Argument("[provider]").choices(providerSchema.options))
    .option("--purge", "with revoke: also delete the catalog entries that discovery added for the provider (for all providers when none is named); entries added with `mirante add` are kept")
    .action(context.action(async (action: string, provider: Provider | undefined, opts: { purge?: boolean }, command: Command) => {
      if (opts.purge && action !== "revoke") throw new Error("--purge only works with revoke");
      const consent = action === "grant" ? "granted" : "declined";
      const providers = provider !== undefined ? [provider] : providerSchema.options;
      await context.config(command).update((discovery, now) => providers.map((item) => setConsent(discovery, item, consent, now)).includes(true));
      for (const item of providers) context.write(`${item} consent: ${consent}\n`);
      if (opts.purge) await purge(context, command, providers);
    }));

  config.command("inventory-consent").description("Grant or revoke consent to read the MCP config files of Claude Code and Codex for the MCP servers screen. One answer for both. Nothing is written to those files.")
    .addArgument(new Argument("<action>").choices(["grant", "revoke"]))
    .action(context.action(async (action: string, _opts: unknown, command: Command) => {
      const consent = action === "grant" ? "granted" : "declined";
      await context.config(command).updateConfig((current, now) => setInventoryConsent(current, consent, now));
      context.write(`inventory consent: ${consent}\n`);
    }));
}
