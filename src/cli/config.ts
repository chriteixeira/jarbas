import path from "node:path";
import { Argument } from "commander";
import type { Command } from "commander";
import { z } from "zod";
import { projectPathSchema, providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { effectiveConfig } from "../config/config.js";
import type { DiscoveryConfig } from "../config/config.js";
import { FEATURES, withCli, withFeature } from "../config/setup.js";
import type { Feature } from "../config/setup.js";
import { canonicalIfExists } from "../storage/paths.js";
import { errorMessage, parseValue } from "./context.js";
import type { CliContext } from "./context.js";

type Filter = "include" | "exclude";

const STATES = ["on", "off"] as const;

/**
 * An argument that takes one of `choices`. The help lists them, but Commander does not check them: its error quotes the typed value. `choice`
 * checks it in the action instead.
 */
function choiceArgument(name: string, choices: readonly string[]): Argument {
  return new Argument(`<${name}>`).choices(choices).argParser((value: string) => value);
}

/** The typed value of the argument `name` when it is one of `choices`. Else the error names the argument and the choices, never the value (`parseValue`). */
function choice<T extends string>(name: string, choices: readonly T[], value: string): T {
  const known: readonly string[] = choices;
  return parseValue(`<${name}>`, z.custom<T>((typed) => typeof typed === "string" && known.includes(typed), { error: `must be one of ${choices.join(", ")}` }), value);
}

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

/** Deletes the discovered entries of `providers`, after the CLI was switched off. If that fails, the error says what stayed as it was. */
async function purge(context: CliContext, command: Command, providers: readonly Provider[]): Promise<void> {
  let removed: number;
  try {
    removed = await context.catalog(command).removeDiscovered(providers);
  } catch (error) {
    throw new Error(`The CLI was switched off, but the purge failed and the catalog entries were kept: ${errorMessage(error)}`, { cause: error });
  }
  context.write(`Purged ${removed} discovered catalog ${removed === 1 ? "entry" : "entries"}.\n`);
}

export function registerConfig(program: Command, context: CliContext): void {
  const config = program.command("config").description("Show or change the setup (which CLIs and features Jarbas may use), the update check, and the discovery settings in the config file.");

  config.command("show").description("Print the effective config as JSON: an option added by an update shows the value it counts as. Does not create the file.")
    .action(context.action(async (_opts: unknown, command: Command) => {
      context.write(`${JSON.stringify(effectiveConfig(await context.config(command).read()), null, 2)}\n`);
    }));

  config.command("sync-mode").description("Set whether `jarbas list` syncs first (auto) or not (manual).")
    .addArgument(choiceArgument("mode", ["auto", "manual"]))
    .action(context.action(async (typed: string, _opts: unknown, command: Command) => {
      const mode = choice("mode", ["auto", "manual"] as const, typed);
      await context.config(command).update((discovery) => {
        if (discovery.syncMode === mode) return false;
        discovery.syncMode = mode;
        return true;
      });
      context.write(`syncMode: ${mode}\n`);
    }));

  config.command("update-check").description("Set whether the terminal UI asks the npm registry, at most once an hour, for a newer Jarbas (on) or never (off). Settings shows it as Check for updates. Other commands never check.")
    .addArgument(choiceArgument("state", STATES))
    .action(context.action(async (typed: string, _opts: unknown, command: Command) => {
      const state = choice("state", STATES, typed);
      const on = state === "on";
      await context.config(command).updateConfig((current) => {
        if (current.checkUpdates === on) return false;
        current.checkUpdates = on;
        return true;
      });
      context.write(`checkUpdates: ${state}\n`);
    }));

  for (const filter of ["include", "exclude"] as const) {
    config.command(filter).description(`Add or remove a project path from the ${filter} list. Paths are stored absolute.`)
      .addArgument(choiceArgument("action", ["add", "remove"]))
      .argument("<path>", "directory, relative to invocation directory")
      .action(context.action(async (typed: string, input: string, _opts: unknown, command: Command) => {
        await setFilter(context, command, filter, choice("action", ["add", "remove"], typed), input);
      }));
  }

  config.command("cli").description("Check (on) or uncheck (off) a CLI in the setup, the same choice as the Setup screen. The first such command saves the setup with only what it names. Nothing is started and nothing is written to the CLI's files.")
    .addArgument(choiceArgument("name", providerSchema.options))
    .addArgument(choiceArgument("state", STATES))
    .option("--purge", "with off: also delete the catalog entries that discovery added for the CLI; entries added with `jarbas add` are kept")
    .action(context.action(async (typedName: string, typedState: string, opts: { purge?: boolean }, command: Command) => {
      const name: Provider = choice("name", providerSchema.options, typedName);
      const state = choice("state", STATES, typedState);
      if (opts.purge && state !== "off") throw new Error("--purge only works with off");
      await context.config(command).updateConfig((current, now) => {
        const next = withCli(current.setup, name, state === "on", now);
        if (next) current.setup = next;
        return next !== undefined;
      });
      context.write(`${name}: ${state}\n`);
      if (opts.purge) await purge(context, command, [name]);
    }));

  config.command("feature").description("Check (on) or uncheck (off) a feature in the setup: sync (Read sessions), mcp (Read MCP servers), skills (Read skills), running (Show running sessions), or limits (Show usage limits). The first such command saves the setup with only what it names.")
    .addArgument(choiceArgument("name", FEATURES))
    .addArgument(choiceArgument("state", STATES))
    .action(context.action(async (typedName: string, typedState: string, _opts: unknown, command: Command) => {
      const name: Feature = choice("name", FEATURES, typedName);
      const state = choice("state", STATES, typedState);
      await context.config(command).updateConfig((current, now) => {
        const next = withFeature(current.setup, name, state === "on", now);
        if (next) current.setup = next;
        return next !== undefined;
      });
      context.write(`${name}: ${state}\n`);
    }));
}
