import path from "node:path";
import { homedir } from "node:os";
import { Command } from "commander";
import { canonicalProject, providerSchema, SessionCatalog } from "../catalog/catalog.js";
import type { CatalogDeps, CatalogEntry } from "../catalog/catalog.js";

export interface SessionsDeps extends CatalogDeps {
  home?: string;
  write?: (output: string) => void;
}

// Also protects error messages containing filesystem paths or invalid user input.
function terminalSafe(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function formatEntry(entry: CatalogEntry): string {
  return [
    `${entry.id} [${entry.provider}] ${JSON.stringify(entry.title)}${entry.archived ? " (archived)" : ""}`,
    `  nativeSessionId: ${JSON.stringify(entry.nativeSessionId)}`,
    `  projectPath: ${JSON.stringify(entry.projectPath)}`,
    ...(entry.purpose ? [`  purpose: ${JSON.stringify(entry.purpose)}`] : []),
    `  catalogCreatedAt: ${entry.createdAt}; catalogUpdatedAt: ${entry.updatedAt}`,
  ].join("\n");
}

export function registerSessions(program: Command, deps: SessionsDeps = {}): void {
  const cwd = deps.cwd ?? process.cwd();
  const write = deps.write ?? ((output: string) => process.stdout.write(output));
  program.option("--catalog <path>", "catalog file (default: ~/.mirante/catalog.json; relative to invocation directory)");

  function catalog(command: Command): SessionCatalog {
    const { catalog: override } = command.optsWithGlobals<{ catalog?: string }>();
    if (override === "") throw new Error("Catalog path must not be empty");
    return new SessionCatalog(override !== undefined ? path.resolve(cwd, override) : path.join(deps.home ?? homedir(), ".mirante", "catalog.json"), { ...deps, cwd });
  }

  function action<T extends unknown[]>(handler: (...args: T) => Promise<void>): (...args: T) => Promise<void> {
    return async (...args) => {
      try { await handler(...args); } catch (error) {
        throw new Error(terminalSafe(error instanceof Error ? error.message : String(error)), { cause: error });
      }
    };
  }

  program.command("add")
    .description("Register metadata only; does not validate the native session's existence.")
    .requiredOption("--provider <provider>", "claude-code or codex")
    .requiredOption("--session-id <id>", "opaque native conversation ID, not an agent profile")
    .requiredOption("--project <dir>", "existing project directory, relative to invocation directory")
    .requiredOption("--title <title>", "local display title")
    .option("--purpose <text>", "optional local purpose")
    .action(action(async (opts: { provider: string; sessionId: string; project: string; title: string; purpose?: string }, command: Command) => {
      const entry = await catalog(command).add({
        provider: providerSchema.parse(opts.provider), nativeSessionId: opts.sessionId,
        projectPath: await canonicalProject(opts.project, cwd), title: opts.title, purpose: opts.purpose,
      });
      write(`${formatEntry(entry)}\n`);
    }));

  program.command("list")
    .description("Search local metadata only; excludes archived entries unless --all is set.")
    .option("--search <text>", "case-insensitive metadata substring")
    .option("--provider <provider>", "claude-code or codex")
    .option("--project <dir>", "existing project directory, relative to invocation directory")
    .option("--all", "include archived entries")
    .option("--json", "print a JSON array")
    .action(action(async (opts: { search?: string; provider?: string; project?: string; all?: boolean; json?: boolean }, command: Command) => {
      const entries = await catalog(command).list({
        search: opts.search, provider: opts.provider !== undefined ? providerSchema.parse(opts.provider) : undefined,
        projectPath: opts.project !== undefined ? await canonicalProject(opts.project, cwd) : undefined, includeArchived: opts.all,
      });
      write(opts.json ? `${JSON.stringify(entries, null, 2)}\n` : `${entries.length ? entries.map(formatEntry).join("\n\n") : "No matching catalog entries."}\n`);
    }));

  program.command("show").argument("<id>", "Mirante catalog UUID")
    .option("--json", "print a JSON object")
    .action(action(async (id: string, opts: { json?: boolean }, command: Command) => {
      const entry = await catalog(command).show(id);
      write(opts.json ? `${JSON.stringify(entry, null, 2)}\n` : `${formatEntry(entry)}\n`);
    }));

  program.command("rename").argument("<id>", "Mirante catalog UUID").argument("<title>", "new local title")
    .action(action(async (id: string, title: string, _opts: unknown, command: Command) => {
      write(`${formatEntry(await catalog(command).rename(id, title))}\n`);
    }));

  for (const [name, archived] of [["archive", true], ["unarchive", false]] as const) {
    program.command(name).description(`${name} local metadata only; never modifies the native session.`)
      .argument("<id>", "Mirante catalog UUID")
      .action(action(async (id: string, _opts: unknown, command: Command) => {
        write(`${formatEntry(await catalog(command).setArchived(id, archived))}\n`);
      }));
  }
}
