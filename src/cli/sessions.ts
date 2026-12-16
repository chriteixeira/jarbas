import path from "node:path";
import type { Command } from "commander";
import { canonicalProject, catalogIdSchema, displayTitle, nativeIdFor, providerSchema } from "../catalog/catalog.js";
import type { CatalogEntry } from "../catalog/catalog.js";
import { registerBackup } from "./backup.js";
import { registerConfig } from "./config.js";
import { registerOpenNative } from "./open-native.js";
import { createContext, parseValue } from "./context.js";
import type { CliDeps } from "./context.js";
import { registerSync, syncBeforeList } from "./sync.js";
import { registerTui } from "./tui.js";

export type SessionsDeps = CliDeps;

/** What `remove` prints. Fixed text: no ID, title, or path. */
export const REMOVED = "Removed the catalog entry. The native session was not changed.";

function lastActivityDate(entry: CatalogEntry): string {
  return (entry.native?.updatedAt ?? entry.updatedAt).slice(0, 10);
}

function entryHeading(entry: CatalogEntry): string {
  const flags = `${entry.archived ? " (archived)" : ""}${entry.missing ? " (missing)" : ""}`;
  const title = entry.title ?? entry.native?.title;
  const shown = title !== undefined ? JSON.stringify(title) : `${displayTitle(entry)} (${path.basename(entry.projectPath)}, ${lastActivityDate(entry)})`;
  return `${entry.id} [${entry.provider}] ${shown}${flags}`;
}

function nativeLines(entry: CatalogEntry): string[] {
  const { native } = entry;
  if (!native) return [];
  return [
    ...(native.title !== undefined ? [`  nativeTitle: ${JSON.stringify(native.title)}`] : []),
    `  nativeUpdatedAt: ${native.updatedAt}${native.createdAt ? `; nativeCreatedAt: ${native.createdAt}` : ""}${native.gitBranch ? `; gitBranch: ${JSON.stringify(native.gitBranch)}` : ""}${native.sizeBytes !== undefined ? `; sizeBytes: ${native.sizeBytes}` : ""}`,
  ];
}

function formatEntry(entry: CatalogEntry): string {
  return [
    entryHeading(entry),
    `  nativeSessionId: ${JSON.stringify(entry.nativeSessionId)}`,
    `  projectPath: ${JSON.stringify(entry.projectPath)}`,
    ...(entry.purpose ? [`  purpose: ${JSON.stringify(entry.purpose)}`] : []),
    `  source: ${entry.source}${entry.firstSeenAt ? `; firstSeenAt: ${entry.firstSeenAt}` : ""}`,
    ...nativeLines(entry),
    `  catalogCreatedAt: ${entry.createdAt}; catalogUpdatedAt: ${entry.updatedAt}`,
  ].join("\n");
}

/** JSON output carries every stored field plus the title that listings display. */
function withDisplayTitle(entry: CatalogEntry): CatalogEntry & { displayTitle: string } {
  return { ...entry, displayTitle: displayTitle(entry) };
}

/** What `add --project` and `list --project` print when the folder cannot be used. Fixed text: never the typed path. */
export const PROJECT_NOT_A_DIRECTORY = "--project must be an existing directory";

/** `canonicalProject` for `--project`, with any failure replaced by the fixed text. */
async function projectOption(directory: string, cwd: string): Promise<string> {
  try {
    return await canonicalProject(directory, cwd);
  } catch (error) {
    throw new Error(PROJECT_NOT_A_DIRECTORY, { cause: error });
  }
}

/** The provider names `--provider` accepts, from the catalog schema. */
const PROVIDER_HELP = providerSchema.options.join(", ");

export function registerSessions(program: Command, deps: SessionsDeps = {}): void {
  const context = createContext(program, deps);
  const { cwd, write, action } = context;
  const catalog = context.catalog;

  program.command("add")
    .description("Register metadata only; does not validate the native session's existence.")
    .requiredOption("--provider <provider>", PROVIDER_HELP)
    .requiredOption("--session-id <id>", "opaque native conversation ID, not an agent profile")
    .requiredOption("--project <dir>", "existing project directory, relative to invocation directory")
    .requiredOption("--title <title>", "local display title")
    .option("--purpose <text>", "optional local purpose")
    .action(action(async (opts: { provider: string; sessionId: string; project: string; title: string; purpose?: string }, command: Command) => {
      const provider = parseValue("--provider", providerSchema, opts.provider);
      const entry = await catalog(command).add({
        provider, nativeSessionId: parseValue("--session-id", nativeIdFor(provider), opts.sessionId),
        projectPath: await projectOption(opts.project, cwd), title: opts.title, purpose: opts.purpose,
      });
      write(`${formatEntry(entry)}\n`);
    }));

  program.command("list")
    .description("List catalog entries; excludes archived entries unless --all is set. Syncs discovered sessions first when the setup is saved and sync mode is auto.")
    .option("--search <text>", "case-insensitive metadata substring")
    .option("--provider <provider>", PROVIDER_HELP)
    .option("--project <dir>", "existing project directory, relative to invocation directory")
    .option("--all", "include archived entries")
    .option("--json", "print a JSON array")
    .option("--no-sync", "skip discovery and list the cached catalog")
    .action(action(async (opts: { search?: string; provider?: string; project?: string; all?: boolean; json?: boolean; sync: boolean }, command: Command) => {
      const filter = {
        search: opts.search, provider: opts.provider !== undefined ? parseValue("--provider", providerSchema, opts.provider) : undefined,
        projectPath: opts.project !== undefined ? await projectOption(opts.project, cwd) : undefined, includeArchived: opts.all,
      };
      if (opts.sync) await syncBeforeList(context, command);
      const entries = await catalog(command).list(filter);
      write(opts.json ? `${JSON.stringify(entries.map(withDisplayTitle), null, 2)}\n` : `${entries.length ? entries.map(formatEntry).join("\n\n") : "No matching catalog entries."}\n`);
    }));

  program.command("show").argument("<id>", "Jarbas catalog UUID")
    .option("--json", "print a JSON object")
    .action(action(async (id: string, opts: { json?: boolean }, command: Command) => {
      const entry = await catalog(command).show(parseValue("<id>", catalogIdSchema, id));
      write(opts.json ? `${JSON.stringify(withDisplayTitle(entry), null, 2)}\n` : `${formatEntry(entry)}\n`);
    }));

  program.command("rename").argument("<id>", "Jarbas catalog UUID").argument("<title>", "new local title")
    .action(action(async (id: string, title: string, _opts: unknown, command: Command) => {
      write(`${formatEntry(await catalog(command).rename(parseValue("<id>", catalogIdSchema, id), title))}\n`);
    }));

  program.command("remove").description("Delete one catalog entry. Local metadata only; the native session is not touched. A later sync adds a discovered session again.")
    .argument("<id>", "Jarbas catalog UUID")
    .action(action(async (id: string, _opts: unknown, command: Command) => {
      await catalog(command).remove(parseValue("<id>", catalogIdSchema, id));
      write(`${REMOVED}\n`);
    }));

  for (const [name, archived] of [["archive", true], ["unarchive", false]] as const) {
    program.command(name).description(`${name} local metadata only; never modifies the native session.`)
      .argument("<id>", "Jarbas catalog UUID")
      .action(action(async (id: string, _opts: unknown, command: Command) => {
        write(`${formatEntry(await catalog(command).setArchived(parseValue("<id>", catalogIdSchema, id), archived))}\n`);
      }));
  }

  registerSync(program, context);
  registerConfig(program, context);
  registerTui(program, context);
  registerOpenNative(program, context);
  registerBackup(program, context);
}
