import fs from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import type { Command } from "commander";
import { ZodError } from "zod";
import type { ZodType } from "zod";
import { SessionCatalog, providerSchema } from "../catalog/catalog.js";
import type { CatalogDeps, Provider } from "../catalog/catalog.js";
import { ConfigStore } from "../config/config.js";
import { createClaudeLister } from "../providers/claude/lister.js";
import { createCodexLister } from "../providers/codex/lister.js";
import { createOpencodeLister } from "../providers/opencode/lister.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import type { VersionSpawn } from "../inventory/check.js";
import type { SpawnFn as BoundedSpawnFn } from "../process/run-bounded.js";
import type { ReadConfigFile } from "../inventory/mcp/config-file.js";
import type { SkillFiles } from "../inventory/skills/skills-read.js";
import type { OsascriptSpawn } from "../launch/iterm.js";
import type { SelfInvocation } from "../launch/self-command.js";
import type { TmuxSpawn } from "../launch/tmux.js";
import type { CliLookup } from "../providers/cli-detect.js";
import type { SessionLister } from "../providers/types.js";
import type { SpawnFn } from "../providers/codex/app-server.js";
import type { QueryFn } from "../providers/claude/account.js";
import type { ClaudeSpawn } from "../providers/claude/spawn.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";
import type { FetchLatest } from "../update/registry-fetch.js";
import type { ScryptParams } from "../backup/frame.js";
import type { ListFolder } from "../backup/folder-names.js";
import { terminalPassword } from "./password-prompt.js";
import type { AskPassword } from "./password-prompt.js";

/** Calls `stop` on Ctrl+C until the returned function is called. */
export type OnInterrupt = (stop: () => void) => () => void;

export interface CliDeps extends CatalogDeps {
  home?: string;
  write?: (output: string) => void;
  /** Warnings and hints. Never stdout, so `--json` output stays parseable. */
  writeError?: (output: string) => void;
  /** Provider listers. Defaults to the Claude Code, Codex, and OpenCode listers; tests inject fakes. */
  listers?: SessionLister[];
  /** True when the TUI can read keys and draw: stdin and stdout are both terminals. */
  isTerminal?: () => boolean;
  /** Overrides the always-excluded temporary roots (tests). */
  tempRoots?: string[];
  /** Overrides the provider listing timeout in milliseconds (tests). */
  syncTimeoutMs?: number;
  /** Overrides the time one CLI detection may take, in milliseconds (tests). */
  detectTimeoutMs?: number;
  /**
   * Draws the TUI and resolves when the user quits, once the screen is gone. A result carries a command
   * to run after that. Defaults to the Ink screen; tests inject a fake.
   */
  runTui?: (props: TuiProps) => Promise<TuiResult | undefined>;
  /** Starts a native CLI and blocks until it exits. Defaults to `spawnNative`; tests inject a fake. */
  launchSpawn?: (command: ResumeCommand) => ChildOutcome;
  /** Starts tmux for the tmux open targets and the switch to a running session. Defaults to `spawnTmux`; tests inject a fake. */
  tmuxSpawn?: TmuxSpawn;
  /** Starts `tmux list-panes` to find the pane of a running session. Defaults to `spawnTmuxPanes`; tests inject a fake. */
  tmuxPanesSpawn?: BoundedSpawnFn;
  /** Starts `ps -o tty= -p <pid>` to find the terminal of a running session. Defaults to `spawnPs`; tests inject a fake. */
  psSpawn?: BoundedSpawnFn;
  /** Starts `<program> --version` for the version checks on Home. Defaults to the inventory's spawn module; tests inject a fake. */
  versionSpawn?: VersionSpawn;
  /** Starts `claude agents --json` for the running sessions of the terminal UI. Defaults to the one module that starts it; tests inject a fake. */
  runningSpawn?: BoundedSpawnFn;
  /** Reads one of the two config files for the MCP servers screen. Defaults to the real read-only file read; tests inject a fake or a temporary home. */
  readConfigFile?: ReadConfigFile;
  /** Lists skill folders and checks the type of a path for the Skills area (it can read no file). Defaults to the real read-only listing; tests inject a fake or a temporary home. */
  skillFiles?: SkillFiles;
  /** Starts `codex app-server` for the Codex overview's account read. Defaults to the one spawn module; tests inject a fake. */
  codexSpawn?: SpawnFn;
  /** The Claude Agent SDK's `query`, for Claude Code's overview's account read. Defaults to the real one; tests inject a fake. */
  claudeQuery?: QueryFn;
  /** Starts `claude` for Claude Code's overview's account read. Defaults to the one spawn module; tests inject a fake. */
  claudeSpawn?: ClaudeSpawn;
  /** Overrides the time the account read may take, in milliseconds (tests). */
  accountTimeoutMs?: number;
  /** The environment: `PATH` for finding tmux, `TMUX` and `TMUX_PANE` for the tmux targets. Defaults to `process.env`; tests inject their own. */
  env?: NodeJS.ProcessEnv;
  /** Starts osascript for the iTerm2 open targets. Defaults to `spawnOsascript`; tests inject a fake. */
  osascriptSpawn?: OsascriptSpawn;
  /** Starts the iTerm2 select script that brings a running session to the front. Defaults to `spawnOsascriptSelect`; tests inject a fake. */
  osascriptSelectSpawn?: BoundedSpawnFn;
  /** The operating system, for the iTerm2 targets (macOS only). Defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** How this Jarbas was started, so a new iTerm2 tab can start it again. Defaults to `process.execPath`, `argv[1]`, and `execArgv`. */
  self?: SelfInvocation;
  /** True when the path is an existing regular file (osascript, node, the entry script). Defaults to the real file system. */
  isFile?: (file: string) => Promise<boolean>;
  /** Asks the npm registry for Jarbas's newest release, for the update check of the terminal UI. Defaults to the one network module; tests inject a fake. */
  fetchLatest?: FetchLatest;
  /** Sets the exit code of the process. Defaults to `process.exitCode`; tests inject a fake so the test process keeps its own. */
  setExitCode?: (code: number) => void;
  /** Asks for the backup password without echo. Defaults to a raw-mode prompt on stdin and stderr; tests inject a fake. */
  askPassword?: AskPassword;
  /** Calls a function on Ctrl+C while a backup is written. Defaults to a SIGINT handler; tests inject a fake. */
  onInterrupt?: OnInterrupt;
  /** Overrides the backup's scrypt cost (tests pass a cheap one). */
  backupScrypt?: ScryptParams;
  /** Overrides the backup's chunk size in bytes (tests pass a small one). */
  backupChunkSize?: number;
  /** Lists one folder (names and types only) for the Restore area's folder search and completion. Defaults to the real listing; tests inject the real one over a temporary home. */
  listFolder?: ListFolder;
}

export interface CliContext {
  deps: CliDeps;
  cwd: string;
  home: string;
  env: NodeJS.ProcessEnv;
  listers: SessionLister[];
  write: (output: string) => void;
  writeError: (output: string) => void;
  isTerminal: () => boolean;
  setExitCode: (code: number) => void;
  platform: NodeJS.Platform;
  self: SelfInvocation;
  isFile: (file: string) => Promise<boolean>;
  askPassword: AskPassword;
  onInterrupt: OnInterrupt;
  catalog: (command: Command) => SessionCatalog;
  config: (command: Command) => ConfigStore;
  /** Wraps a command handler so that error messages cannot carry terminal controls. */
  action: <T extends unknown[]>(handler: (...args: T) => Promise<void>) => (...args: T) => Promise<void>;
}

/** The default lister of each provider, given where to look for its program. A `Record`, so a new provider fails to compile until it has one. */
const DEFAULT_LISTERS: Record<Provider, (cli: CliLookup) => SessionLister> = {
  "claude-code": (cli) => createClaudeLister(undefined, cli),
  codex: (cli) => createCodexLister({ cli }),
  opencode: (cli) => createOpencodeLister({ cli }),
};

/** The real terminal check behind `isTerminal`. Shared with the entry point, which decides what bare `jarbas` does. */
export function stdioIsTerminal(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

async function isRegularFile(file: string): Promise<boolean> {
  try {
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

function interruptOnSigint(stop: () => void): () => void {
  process.on("SIGINT", stop);
  return () => { process.off("SIGINT", stop); };
}

// Also protects error messages containing filesystem paths or invalid user input.
export function terminalSafe(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Names the first problem of a failed validation in one line: the message, with the path inside the data when it has one. Never the value. */
function zodMessage(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "invalid input";
  const where = issue.path.map(String).join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}

/**
 * Parses one option or argument value. A failure reads `<name>: <message>` (for example `--provider: ...`)
 * and never carries the value, which can be anything the user typed.
 */
export function parseValue<T>(name: string, schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new Error(`${name}: ${result.error.issues[0]?.message ?? "invalid input"}`, { cause: result.error });
}

/** The one-line message of any error: the first Zod issue for a validation error, else the error's own message. */
export function errorMessage(error: unknown): string {
  if (error instanceof ZodError) return zodMessage(error);
  return error instanceof Error ? error.message : String(error);
}

/** Registers the global options and returns what every command needs, with the injected dependencies applied. */
export function createContext(program: Command, deps: CliDeps): CliContext {
  const cwd = deps.cwd ?? process.cwd();
  const home = deps.home ?? homedir();
  const dataDirectory = path.join(home, ".jarbas");
  const dataFile = (name: string): string => path.join(dataDirectory, name);
  program.option("--catalog <path>", "catalog file (default: ~/.jarbas/catalog.json; relative to invocation directory)");
  program.option("--config <path>", "config file (default: ~/.jarbas/config.json; relative to invocation directory; does not follow --catalog)");

  function resolveFile(override: string | undefined, name: string, label: string): string {
    if (override === "") throw new Error(`${label} path must not be empty`);
    return override !== undefined ? path.resolve(cwd, override) : dataFile(name);
  }

  const env = deps.env ?? process.env;
  const cli = { env }; // The default listers look for their program on the injected PATH too, not only tmux detection.

  return {
    deps, cwd, home, env,
    listers: deps.listers ?? providerSchema.options.map((provider) => DEFAULT_LISTERS[provider](cli)),
    write: deps.write ?? ((output) => { process.stdout.write(output); }),
    writeError: deps.writeError ?? ((output) => { process.stderr.write(output); }),
    isTerminal: deps.isTerminal ?? stdioIsTerminal,
    setExitCode: deps.setExitCode ?? ((code) => { process.exitCode = code; }),
    platform: deps.platform ?? process.platform,
    self: deps.self ?? { execPath: process.execPath, entry: process.argv[1], execArgv: process.execArgv },
    isFile: deps.isFile ?? isRegularFile,
    askPassword: deps.askPassword ?? terminalPassword(process.stdin, process.stderr),
    onInterrupt: deps.onInterrupt ?? interruptOnSigint,
    catalog: (command) => {
      const { catalog } = command.optsWithGlobals<{ catalog?: string }>();
      return new SessionCatalog(resolveFile(catalog, "catalog.json", "Catalog"), { ...deps, cwd, managedDirectory: catalog === undefined ? dataDirectory : undefined });
    },
    config: (command) => {
      const { config } = command.optsWithGlobals<{ config?: string }>();
      return new ConfigStore(resolveFile(config, "config.json", "Config"), { now: deps.now, cwd, managedDirectory: config === undefined ? dataDirectory : undefined });
    },
    action: (handler) => async (...args) => {
      try { await handler(...args); } catch (error) {
        throw new Error(terminalSafe(errorMessage(error)), { cause: error });
      }
    },
  };
}
