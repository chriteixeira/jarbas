import { homedir } from "node:os";
import type { Command } from "commander";
import { canonicalProject } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { consentOf, inventoryConsentOf } from "../config/config.js";
import { readConfigFile } from "../inventory/config-file.js";
import { runVersionCheck } from "../inventory/check.js";
import { readMcpServers } from "../inventory/mcp-read.js";
import { INVENTORY_PROVIDERS, createMcpProbe, createVersionProbe } from "../inventory/probe.js";
import type { InventoryProbe } from "../inventory/probe.js";
import { DETECT_TIMEOUT_MS, createOpener, createPreparer, describeOutcome, exitCodeFor, runGuarded } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import { OSASCRIPT_PATH, createItermOpener, itermAvailability } from "../launch/iterm.js";
import type { ItermAvailability } from "../launch/iterm.js";
import { spawnOsascript } from "../launch/osascript-spawn.js";
import { checkedSelfWords } from "../launch/self-command.js";
import { spawnNative } from "../launch/spawn.js";
import { TMUX_PROGRAM, createTmuxOpener, detectTmux } from "../launch/tmux.js";
import { spawnTmux } from "../launch/tmux-spawn.js";
import { detectCli } from "../providers/cli-detect.js";
import { canonicalIfExists } from "../storage/paths.js";
import type { TuiData } from "../tui/app.js";
import type { SyncOutcome } from "../tui/sync-line.js";
import type { ScopeStart } from "../tui/scope.js";
import { runTui } from "../tui/run.js";
import type { CliContext } from "./context.js";
import { runSync } from "./sync.js";

export const NOT_A_TERMINAL = "mirante tui needs an interactive terminal";
/** The no-consent hint inside the TUI. `tui` has no --no-sync, so unlike the `list` hint it does not mention it. */
export const TUI_HINT = "Discovery is off until you consent. Quit and run `mirante sync` to enable it.";

/** Fixed texts for the scope options. They never carry the path the user typed. */
export const SCOPE_CONFLICT = "--global and --path cannot be used together";
export const PATH_NOT_A_DIRECTORY = "--path must be an existing directory";

interface TuiOptions {
  global?: boolean;
  path?: string;
}

/**
 * The scope folder the screen starts with, as a real path. `--path` is checked like a project directory
 * (it must exist and be a directory, a relative path resolves from the invocation directory). Without it
 * the invocation directory is used, also for `--global`, where it is the folder `s` switches to.
 */
async function resolveScope(context: CliContext, opts: TuiOptions): Promise<ScopeStart> {
  if (opts.path !== undefined) {
    try {
      return { folder: await canonicalProject(opts.path, context.cwd), mode: "path" };
    } catch (error) {
      throw new Error(PATH_NOT_A_DIRECTORY, { cause: error });
    }
  }
  return { folder: await canonicalIfExists(context.cwd), mode: opts.global ? "global" : "here" };
}

/**
 * The iTerm2 availability. osascript is looked for only on macOS inside iTerm2, and the files that
 * start Mirante again only when the targets are available.
 */
async function detectIterm(context: CliContext): Promise<{ iterm: ItermAvailability; selfWords: string[] | undefined }> {
  const { platform, env } = context;
  const candidate = itermAvailability({ platform, env, osascriptExists: true });
  const iterm = candidate.available ? itermAvailability({ platform, env, osascriptExists: await context.isFile(OSASCRIPT_PATH) }) : candidate;
  return { iterm, selfWords: iterm.available ? await checkedSelfWords(context.self, context.isFile) : undefined };
}

/**
 * The version checks, started when the screen starts (Home) and again on `r`. A provider's discovery consent, read from the config
 * every time they run, allows its `--version` check, so a grant or revoke made since the start is honoured. A config that cannot be
 * read means no consent: nothing is started. They read no MCP config file.
 */
function createVersions(context: CliContext, command: Command): InventoryProbe {
  return createVersionProbe({
    listers: context.listers,
    detectTimeoutMs: context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS,
    granted: async () => {
      const { discovery } = await context.config(command).read();
      return new Set<Provider>(INVENTORY_PROVIDERS.filter((provider) => consentOf(discovery, provider) === "granted"));
    },
    checkVersion: (program, signal) => runVersionCheck(program, { spawnProcess: context.deps.versionSpawn, signal }),
  });
}

/**
 * The MCP servers read, started every time the MCP servers area opens and never on Home. The one inventory consent, read from the config
 * every time, allows reading the two MCP config files. A config that cannot be read means no consent: no file is opened.
 */
function createMcp(context: CliContext, command: Command, home: string): InventoryProbe {
  return createMcpProbe({
    mcpAllowed: async () => inventoryConsentOf(await context.config(command).read()) === "granted",
    readMcp: () => readMcpServers({ home, env: context.env, read: context.deps.readConfigFile ?? readConfigFile }),
  });
}

/**
 * `mirante tui`, also what bare `mirante` runs on a terminal: syncs the same way `list` does, then
 * shows Home (what is installed, the sync, and the areas) until the user quits. Its Sessions area shows the sessions of the folder it was started
 * in and everything below it, `--path` picks another folder, `--global` the whole machine. The sync is global either way. Sync notices go to the status line, never to stderr,
 * because the screen owns the terminal. When the user opens a session with "quit Mirante after", the
 * native CLI runs here, after the screen has gone, and its exit code becomes Mirante's.
 */
export function registerTui(program: Command, context: CliContext): void {
  program.command("tui")
    .description("Open the session workspace screen: search sessions and open one in its native CLI. Shows the sessions of the current folder and below (press s for all of them). Needs an interactive terminal.")
    .option("--global", "show the sessions of the entire machine, not only this folder")
    .option("--path <folder>", "show the sessions of this folder and below (must exist; relative to invocation directory)")
    .action(context.action(async (opts: TuiOptions, command: Command) => {
      if (opts.global && opts.path !== undefined) throw new Error(SCOPE_CONFLICT);
      if (!context.isTerminal()) throw new Error(NOT_A_TERMINAL);
      const scope = await resolveScope(context, opts);
      // The start-up sync obeys the sync mode. `r` is an explicit request, so it syncs in manual mode too.
      const load = async (explicit: boolean): Promise<TuiData> => {
        const { notices, kind } = await runSync(context, command, TUI_HINT, { explicit, statusLine: true });
        const sync: SyncOutcome = kind === "ran" ? { kind: "finished", at: (context.deps.now?.() ?? new Date()).toISOString() } : { kind };
        return { notices, sync, entries: await context.catalog(command).list({ includeArchived: true }) };
      };
      const launcher: LauncherDeps = {
        listers: context.listers, spawn: context.deps.launchSpawn ?? spawnNative, detectTimeoutMs: context.deps.detectTimeoutMs,
      };
      const home = context.deps.home ?? homedir();
      const tmux = await detectTmux(context.env, () => detectCli(TMUX_PROGRAM, { env: context.env }), context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
      const { iterm, selfWords } = await detectIterm(context);
      const result = await (context.deps.runTui ?? runTui)({
        ...(await load(false)), reload: () => load(true), open: createOpener(launcher), prepare: createPreparer(launcher), scope, home,
        versions: createVersions(context, command), mcp: createMcp(context, command, home),
        tmux, openTmux: createTmuxOpener(tmux, context.deps.tmuxSpawn ?? spawnTmux),
        iterm, openIterm: createItermOpener(iterm, selfWords, context.deps.osascriptSpawn ?? spawnOsascript, context.env.PATH),
      });
      // "Here, quit Mirante after": the screen is already gone. The same spawn module and signal guard
      // run the native CLI, then Mirante exits with its code and prints nothing of its own.
      if (result) {
        const outcome = await runGuarded(result.launch.command, launcher);
        if (outcome.failed) context.writeError(`${describeOutcome(result.launch.program, outcome)}\n`);
        context.setExitCode(exitCodeFor(outcome));
      }
    }));
}
