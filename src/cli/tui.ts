import { homedir } from "node:os";
import type { Command } from "commander";
import { canonicalProject, providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { checkUpdatesShown, effectiveConfig, syncModeFor, syncsOnStart } from "../config/config.js";
import { allowedProviders, allows, effectiveCheckUpdates, newOptions, savedSetup, withAnnounced } from "../config/setup.js";
import type { SetupChoice, SetupOption } from "../config/setup.js";
import { readConfigFile } from "../inventory/mcp/config-file.js";
import { runVersionCheck } from "../inventory/check.js";
import { MCP_PROVIDERS, MCP_UNREADABLE, readMcpServers } from "../inventory/mcp/mcp-read.js";
import type { McpRead, McpResult } from "../inventory/mcp/mcp-read.js";
import { createAreaRead, createVersionProbe } from "../inventory/probe.js";
import { realSkillFiles } from "../inventory/skills/skills-files.js";
import { SKILLS_PROVIDERS, readSkillFolders, skillsFailed } from "../inventory/skills/skills-read.js";
import type { SkillsRead, SkillsResult } from "../inventory/skills/skills-read.js";
import { ACCOUNT_READ_TIMEOUT_MS } from "../inventory/account/account-read.js";
import type { AccountDeps } from "../inventory/account/account-read.js";
import { ACCOUNTS_READ_TIMEOUT_MS, readAccountsWithin } from "../inventory/account/accounts-read.js";
import type { AccountGate, AccountsRead } from "../inventory/account/accounts-read.js";
import { ACCOUNT_PROVIDERS } from "../providers/account.js";
import { READ_TIMEOUT_MS } from "../inventory/probe.js";
import type { AreaRead, VersionProbe } from "../inventory/probe.js";
import { within } from "../process/within.js";
import { createOpener, createPreparer, describeOutcome, exitCodeFor, runGuarded } from "../launch/open.js";
import type { LauncherDeps } from "../launch/open.js";
import { ITERM_TEXTS, itermSessionId } from "../launch/iterm.js";
import type { ItermAvailability } from "../launch/iterm.js";
import { spawnOsascript } from "../launch/osascript-spawn.js";
import { spawnNative } from "../launch/spawn.js";
import { createTerminals } from "../launch/terminal.js";
import type { BuiltTerminal, TerminalDeps } from "../launch/terminal.js";
import { TMUX_TEXTS } from "../launch/tmux.js";
import type { TmuxAvailability } from "../launch/tmux.js";
import { createRunningJump } from "../launch/jump.js";
import type { RunningJump } from "../launch/jump.js";
import { PS_PROGRAM, locateRunning, selectItermSession } from "../launch/locate.js";
import { spawnTmux } from "../launch/tmux-spawn.js";
import { DETECT_TIMEOUT_MS, detectCli, detectWithTimeout, findCli } from "../providers/cli-detect.js";
import { readClaudeRunning } from "../providers/claude/running.js";
import { createRunningRead } from "../providers/running.js";
import type { RunningRead } from "../providers/running.js";
import { canonicalIfExists } from "../storage/paths.js";
import type { TuiData } from "../tui/app.js";
import type { BackupCreate, BackupRestore } from "../tui/app-types.js";
import { checkBackup, createBackup } from "../backup/create.js";
import { errnoOf } from "../backup/archive.js";
import { scanBackup } from "../backup/scan.js";
import { restoreBackup } from "../backup/restore.js";
import { isFolder } from "../backup/restore-files.js";
import { findFolders, folderNamesIn } from "../backup/find-folders.js";
import { listFolder } from "../backup/folder-names.js";
import { providerRestoreSources } from "../providers/restore.js";
import type { SyncOutcome } from "../tui/screens/home/sync-line.js";
import type { ScopeStart } from "../tui/screens/sessions/scope.js";
import { runTui } from "../tui/run.js";
import type { CliContext } from "./context.js";
import { runSync } from "./sync.js";
import { backupSources, restorableLabels } from "./backup.js";
import { readUpdateCache, updateFileFor, writeUpdateCache } from "../update/cache.js";
import { checkForUpdate, updateCheckAllowed } from "../update/check.js";
import type { UpdateCheck } from "../update/check.js";
import { updateCommand } from "../update/install-method.js";
import { fetchLatest } from "../update/registry-fetch.js";
import { runningFile } from "../update/running-file.js";
import { JARBAS_VERSION } from "../version.js";

export const NOT_A_TERMINAL = "jarbas tui needs an interactive terminal";
/** The not-set-up hint inside the TUI (a sync that finds the setup unsaved). `tui` has no --no-sync, so unlike the `list` hint it does not mention it. */
export const TUI_HINT = "Jarbas is not set up. Open Settings on Home to choose what it may do.";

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

/** What the terminals are detected and built with: the injected environment, file check, and spawns, or the real spawn modules. */
function terminalDeps(context: CliContext): TerminalDeps {
  return {
    env: context.env, platform: context.platform, isFile: context.isFile, self: context.self, detectTimeoutMs: context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS,
    tmuxSpawn: context.deps.tmuxSpawn ?? spawnTmux, osascriptSpawn: context.deps.osascriptSpawn ?? spawnOsascript,
  };
}

/**
 * What the jump to a running session reaches with, read from the terminals (the jump is not built from the list yet): the tmux availability,
 * with the detected path and the pane, and the iTerm2 one. A terminal missing from the list counts as unavailable.
 */
function jumpReach(terminals: readonly BuiltTerminal[]): { tmux: TmuxAvailability; iterm: ItermAvailability } {
  const tmux = terminals.find((terminal) => terminal.id === "tmux");
  const iterm = terminals.find((terminal) => terminal.id === "iterm");
  return {
    tmux: tmux?.availability ?? { available: false, reason: TMUX_TEXTS.notInside },
    iterm: iterm?.availability ?? { available: false, reason: ITERM_TEXTS.notInIterm },
  };
}

/**
 * The version checks, started when the setup is saved (at once when it was saved before) and again on `r`. The setup, read from the config
 * every time they run, allows a program's `--version` check when its CLI is checked, so a change made since the start is honoured. A config
 * that cannot be read allows nothing: no program is started. They read no MCP config file.
 */
function createVersions(context: CliContext, command: Command): VersionProbe {
  return createVersionProbe({
    listers: context.listers,
    detectTimeoutMs: context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS,
    allowed: async () => new Set(allowedProviders((await context.config(command).read()).setup, "version", providerSchema.options)),
    checkVersion: (program, signal) => runVersionCheck(program, { spawnProcess: context.deps.versionSpawn, signal }),
  });
}

/**
 * The MCP servers read, started every time the MCP servers area or an agent's overview opens (then for that one CLI) and never on Home. The setup, read from the config every time, allows
 * a CLI's file when the CLI and Read MCP servers are both checked. A config that cannot be read allows nothing: no file is opened.
 */
function createMcp(context: CliContext, command: Command, home: string): AreaRead<McpResult> {
  return createAreaRead<McpRead>({
    allowed: async () => new Set(allowedProviders((await context.config(command).read()).setup, "mcp", MCP_PROVIDERS)),
    read: (allowed) => readMcpServers({ home, env: context.env, read: context.deps.readConfigFile ?? readConfigFile, allowed }),
    failed: () => MCP_UNREADABLE,
  });
}

/**
 * The Skills area's folder listing, started every time the area or an agent's overview opens (then for that one CLI) and never on Home. The setup, read from the config every time, allows a CLI's
 * folders when the CLI and Read skills are both checked. A config that cannot be read allows nothing: no folder is listed. Nothing is read from a file.
 */
function createSkills(context: CliContext, command: Command, home: string): AreaRead<SkillsResult> {
  return createAreaRead<SkillsRead>({
    allowed: async () => new Set(allowedProviders((await context.config(command).read()).setup, "skills", SKILLS_PROVIDERS)),
    read: (allowed, signal) => readSkillFolders({ home, env: context.env, files: context.deps.skillFiles ?? realSkillFiles, allowed, signal }),
    failed: skillsFailed,
  });
}

/**
 * The running sessions of the terminal UI (the one-shot commands never ask), Claude Code only. The setup, read from the config every time, allows
 * the read when the Claude Code CLI and Show running sessions are both checked; only then is `claude` looked for on PATH and started once with
 * `agents --json`. A config that cannot be read, a `claude` that is not found, and any failure of the run are an empty list. Nothing is stored.
 */
function createRunning(context: CliContext, command: Command): RunningRead {
  return createRunningRead({
    allowed: async () => allows((await context.config(command).read()).setup, "running", "claude-code"),
    program: () => findCli(context.listers.find((lister) => lister.provider === "claude-code"), context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS),
    read: (program, signal) => readClaudeRunning(program, { spawnProcess: context.deps.runningSpawn, signal }),
  });
}

/**
 * The jump to a running session, for Enter on a session the list marks as running. The setup, read from the config every time, allows it when the
 * Claude Code CLI and Show running sessions are both checked; only then, and only when Jarbas runs inside tmux or the iTerm2 targets are
 * available, is `ps` looked for on PATH and asked for the process's terminal. Inside tmux, tmux is asked for its panes and `tmux switch-client`
 * started for the pane found; else, with iTerm2 available, the select script asks iTerm2 to bring the session on that terminal to the front.
 * Nothing is stored.
 */
function createJump(context: CliContext, command: Command, tmux: TmuxAvailability, iterm: ItermAvailability): RunningJump {
  const findPs = async (): Promise<string | undefined> => {
    const found = await detectWithTimeout(() => detectCli(PS_PROGRAM, { env: context.env }), context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
    return found.cli === "found" ? found.path : undefined;
  };
  const own = itermSessionId(context.env.ITERM_SESSION_ID);
  return createRunningJump({
    allowed: async () => allows((await context.config(command).read()).setup, "running", "claude-code"),
    tmux,
    iterm,
    locate: (pid, signal) => locateRunning(pid, { tmux, iterm, findPs, psSpawn: context.deps.psSpawn, panesSpawn: context.deps.tmuxPanesSpawn, signal }),
    tmuxSpawn: context.deps.tmuxSpawn ?? spawnTmux,
    selectIterm: (tty, signal) => selectItermSession(tty, { own, spawnProcess: context.deps.osascriptSelectSpawn, signal }),
  });
}

/**
 * The update check of the terminal UI (the one-shot commands never run it). The config is read again when it starts: without a saved setup
 * and "Check for updates" counting as checked, or with `CI` or `NO_UPDATE_NOTIFIER` set, nothing is read and nothing is asked. The result of the last
 * request is kept in `update.json` next to the config file (it follows `--config`), and a fresh one is used without a request.
 */
function createUpdates(context: CliContext, command: Command): UpdateCheck {
  return (signal) => {
    const config = context.config(command);
    const file = updateFileFor(config.file);
    return checkForUpdate({
      allowed: async () => updateCheckAllowed(await config.read(), context.env),
      readCache: () => readUpdateCache(file),
      writeCache: (cache) => writeUpdateCache(file, cache, config.managedDirectory),
      fetchLatest: context.deps.fetchLatest ?? fetchLatest,
      now: () => context.deps.now?.() ?? new Date(),
      current: JARBAS_VERSION,
      command: async () => updateCommand(await runningFile()),
    }, signal);
  };
}

/**
 * The account reads of the terminal UI (the one-shot commands never ask), into the app's store, which keeps them in memory until Jarbas quits.
 * The setup, read from the config every time (bounded), gates each CLI: without `only` every CLI with a reader that Show usage limits allows (the CLI
 * and the option checked), with `only` that overview's CLI when it is checked. A config that cannot be read, or a setup never saved, allows nothing:
 * no program is started. The CLIs are read one after the other, each through the program detection found (`claude` through the Claude Agent SDK and
 * its one spawn module, or `codex app-server` through its one spawn module), bounded as a whole by `ACCOUNTS_READ_TIMEOUT_MS` (one CLI:
 * `ACCOUNT_READ_TIMEOUT_MS`). Nothing is written, logged, or printed.
 */
function createAccounts(context: CliContext, command: Command, home: string): AccountsRead {
  const deps: AccountDeps = {
    listers: context.listers,
    detectTimeoutMs: context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS,
    home,
    codexSpawn: context.deps.codexSpawn,
    claudeQuery: context.deps.claudeQuery,
    claudeSpawn: context.deps.claudeSpawn,
  };
  return async (signal, onResult, only) => {
    if (signal.aborted) return;
    const setup = await within(async () => (await context.config(command).read()).setup, READ_TIMEOUT_MS);
    if (signal.aborted) return;
    const action = only === undefined ? "limits" : "account";
    const gate: AccountGate = (provider) => setup !== undefined && allows(setup, action, provider);
    const bound = context.deps.accountTimeoutMs ?? (only === undefined ? ACCOUNTS_READ_TIMEOUT_MS : ACCOUNT_READ_TIMEOUT_MS);
    await readAccountsWithin(only === undefined ? ACCOUNT_PROVIDERS : [only], gate, deps, signal, onResult, bound);
  };
}

/**
 * The Restore area's passes over a backup file and its folder checks, the same code as `jarbas backup list` and `restore`: the stores are the
 * ones under `home` that have restore rules (Claude Code). Nothing runs until the user types a file and a password on that page; the password
 * comes with each call and is kept nowhere. The folder search lists folders below `home` only after the user says Yes on that page, and the
 * folder completion lists one folder only when Tab is pressed; both read names only.
 */
function createBackupRestore(context: CliContext, home: string): BackupRestore {
  const list = context.deps.listFolder ?? listFolder;
  return {
    cwd: context.cwd,
    scan: (file, password, signal) => scanBackup({ file, password, sources: providerRestoreSources(home), signal }),
    restore: (request, signal) => restoreBackup({ ...request, sources: providerRestoreSources(home), signal }),
    folderExists: isFolder,
    findFolders: (names, signal) => findFolders({ home, names, signal, list }),
    listFolders: (parent) => folderNamesIn(list, parent),
  };
}

/**
 * The Create page's checks and write, the same code, sources, and parameters as `jarbas backup create`: every store under `home` and Jarbas's own
 * catalog and config. Nothing runs until the user types a file on that page (the checks), and a password twice and confirms (the write); the password
 * comes with the call and is kept nowhere. A write that throws (a file that went away after it was placed) is a fixed failure with its system code.
 */
function createBackupCreate(context: CliContext, home: string): BackupCreate {
  const sources = backupSources(home);
  const now = (): Date => context.deps.now?.() ?? new Date();
  return {
    cwd: context.cwd,
    now,
    check: (file) => checkBackup(file, sources),
    create: (file, password, signal) => createBackup({
      file, sources, home, password, now, platform: context.platform, scrypt: context.deps.backupScrypt, chunkSize: context.deps.backupChunkSize, signal,
    }).catch((error: unknown) => ({ ok: false as const, failure: { code: "write-failed" as const, errno: errnoOf(error) } })),
    restorable: restorableLabels(home),
  };
}

/** The CLIs found on PATH, for the Setup screen's `(not found)` and its defaults. Nothing is started: this is the lister's `detect()`. */
async function detectInstalled(context: CliContext): Promise<Set<Provider>> {
  const timeoutMs = context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS;
  const found = await Promise.all(context.listers.map(async (lister) => (await findCli(lister, timeoutMs)) !== undefined ? lister.provider : undefined));
  return new Set(found.filter((provider): provider is Provider => provider !== undefined));
}

/**
 * What the config says about the setup: a saved choice, none saved yet, or a config that cannot be read. Each also carries "Sync on start" (the
 * sync mode `auto`) and "Check for updates" (`checkUpdatesShown`), which the Setup screen shows beside the choice: both true when the config cannot
 * be read, as on a first start. The saved choice is the effective one (`effectiveConfig`): an option the setup was never offered shows its default.
 * A saved choice also carries the options Home names once (`newOptions`, from the stored config, not the effective one).
 */
interface ScreenOptions {
  syncOnStart: boolean;
  checkUpdates: boolean;
}
type SavedSetup = ({ state: "saved"; choice: SetupChoice; newOptions: SetupOption[] } | { state: "none" } | { state: "unreadable" }) & ScreenOptions;

async function readSavedSetup(context: CliContext, command: Command): Promise<SavedSetup> {
  try {
    const config = await context.config(command).read();
    const { setup, discovery } = effectiveConfig(config);
    const options = { syncOnStart: syncsOnStart(discovery.syncMode), checkUpdates: checkUpdatesShown(config) };
    return setup.saved ? { state: "saved", choice: { clis: setup.clis, features: setup.features }, newOptions: newOptions(config), ...options } : { state: "none", ...options };
  } catch {
    return { state: "unreadable", syncOnStart: true, checkUpdates: true };
  }
}

/**
 * `jarbas tui`, also what bare `jarbas` runs on a terminal: on the first start (no saved setup) it shows the Setup screen and runs nothing
 * until the user saves; after that it shows Home (what is installed, the sync, and the areas) at once with the stored entries, syncs the
 * same way `list` does right after the first draw, and stays until the user quits. Its Sessions area shows the sessions of the folder it was started
 * in and everything below it, `--path` picks another folder, `--global` the whole machine. The sync is global either way. Sync notices go to the status line, never to stderr,
 * because the screen owns the terminal. When the user opens a session with "quit Jarbas after", the
 * native CLI runs here, after the screen has gone, and its exit code becomes Jarbas's.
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
      // The start-up sync and the one after a save obey the sync mode. `r` is an explicit request, so it syncs in manual mode too.
      const load = async (explicit: boolean): Promise<TuiData> => {
        const { notices, kind } = await runSync(context, command, TUI_HINT, { explicit, statusLine: true });
        const sync: SyncOutcome = kind === "ran" ? { kind: "finished", at: (context.deps.now?.() ?? new Date()).toISOString() } : { kind };
        return { notices, sync, entries: await context.catalog(command).list({ includeArchived: true }) };
      };
      const launcher: LauncherDeps = {
        listers: context.listers, spawn: context.deps.launchSpawn ?? spawnNative, detectTimeoutMs: context.deps.detectTimeoutMs,
      };
      const home = context.deps.home ?? homedir();
      // Detection looks on PATH only (nothing is started), each bounded by the detection timeout, so it may run before the first draw. The terminals (in
      // their order) and the CLIs, all at once.
      const [terminals, installed] = await Promise.all([createTerminals(terminalDeps(context)), detectInstalled(context)]);
      const reach = jumpReach(terminals);
      // Nothing runs before the first save: without a saved setup there is no sync, and the Setup screen is the first screen. With a saved setup
      // the screen is drawn at once with the stored entries, and the start-up sync (`reload(false)`, which obeys Sync on start) runs right after
      // the first draw. A config that cannot be read goes through the sync here (it stops at the config read, before any lister is asked), which
      // reports it as its fixed status text, and starts on the Setup screen too.
      const saved = await readSavedSetup(context, command);
      const setup = saved.state === "saved" ? saved.choice : undefined;
      const stored = async (): Promise<TuiData> => ({ notices: [], sync: { kind: "nothing" }, entries: await context.catalog(command).list({ includeArchived: true }) });
      const initial: TuiData = saved.state === "unreadable" ? await load(false) : await stored();
      // One write for the setup and, when the Setup screen asks, the sync mode and the update check. The setup always changes (its time moves), so the update always writes.
      // The saved setup records every option as offered, so "Check for updates" is written too: a turn-on (which passes none) keeps what it counted as.
      const saveSetup = async (choice: SetupChoice, syncOnStart?: boolean, checkUpdates?: boolean): Promise<void> => {
        await context.config(command).updateConfig((current, now) => {
          const updatesOn = checkUpdates ?? effectiveCheckUpdates(current);
          current.setup = savedSetup(choice, now);
          if (syncOnStart !== undefined) current.discovery.syncMode = syncModeFor(syncOnStart);
          current.checkUpdates = updatesOn;
          return true;
        });
      };
      // Only the terminal UI records which new options Home named; the one-shot commands never write it. The list only grows, and no option changes.
      const announce = async (options: readonly SetupOption[]): Promise<void> => {
        await context.config(command).updateConfig((current) => {
          const announced = withAnnounced(current.announced, options);
          if (announced !== undefined) current.announced = announced;
          return announced !== undefined;
        });
      };
      const result = await (context.deps.runTui ?? runTui)({
        ...initial, setup, newOptions: saved.state === "saved" ? saved.newOptions : [], announce, syncOnMount: saved.state === "saved", syncOnStart: saved.syncOnStart, checkUpdates: saved.checkUpdates, updates: createUpdates(context, command), running: createRunning(context, command), jump: createJump(context, command, reach.tmux, reach.iterm), installed, saveSetup, reload: load, open: createOpener(launcher), prepare: createPreparer(launcher), scope, home,
        versions: createVersions(context, command), mcp: createMcp(context, command, home), skills: createSkills(context, command, home), accounts: createAccounts(context, command, home),
        backup: createBackupRestore(context, home), backupCreate: createBackupCreate(context, home), terminals,
      });
      // "Here, quit Jarbas after": the screen is already gone. The same spawn module and signal guard
      // run the native CLI, then Jarbas exits with its code and prints nothing of its own.
      if (result) {
        const outcome = await runGuarded(result.launch.command, launcher);
        if (outcome.failed) context.writeError(`${describeOutcome(result.launch.program, outcome)}\n`);
        context.setExitCode(exitCodeFor(outcome));
      }
    }));
}
