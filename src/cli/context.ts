import fs from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import type { Command } from "commander";
import { SessionCatalog } from "../catalog/catalog.js";
import type { CatalogDeps } from "../catalog/catalog.js";
import { ConfigStore } from "../config/config.js";
import { createClaudeLister } from "../providers/claude/lister.js";
import { createCodexLister } from "../providers/codex/lister.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import type { OsascriptSpawn } from "../launch/iterm.js";
import type { SelfInvocation } from "../launch/self-command.js";
import type { TmuxSpawn } from "../launch/tmux.js";
import type { SessionLister } from "../providers/types.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/result.js";
import { askLine } from "./prompt.js";

export interface CliDeps extends CatalogDeps {
  home?: string;
  write?: (output: string) => void;
  /** Warnings and hints. Never stdout, so `--json` output stays parseable. */
  writeError?: (output: string) => void;
  /** Provider listers. Defaults to the Claude Code and Codex listers; tests inject fakes. */
  listers?: SessionLister[];
  /** Asks one question and returns the typed answer. */
  prompt?: (question: string) => Promise<string>;
  /** True when a person can answer a question. */
  isInteractive?: () => boolean;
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
  /** Starts tmux for the tmux open targets. Defaults to `spawnTmux`; tests inject a fake. */
  tmuxSpawn?: TmuxSpawn;
  /** The environment: `PATH` for finding tmux, `TMUX` and `TMUX_PANE` for the tmux targets. Defaults to `process.env`; tests inject their own. */
  env?: NodeJS.ProcessEnv;
  /** Starts osascript for the iTerm2 open targets. Defaults to `spawnOsascript`; tests inject a fake. */
  osascriptSpawn?: OsascriptSpawn;
  /** The operating system, for the iTerm2 targets (macOS only). Defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** How this Mirante was started, so a new iTerm2 tab can start it again. Defaults to `process.execPath`, `argv[1]`, and `execArgv`. */
  self?: SelfInvocation;
  /** True when the path is an existing regular file (osascript, node, the entry script). Defaults to the real file system. */
  isFile?: (file: string) => Promise<boolean>;
  /** Sets the exit code of the process. Defaults to `process.exitCode`; tests inject a fake so the test process keeps its own. */
  setExitCode?: (code: number) => void;
}

export interface CliContext {
  deps: CliDeps;
  cwd: string;
  env: NodeJS.ProcessEnv;
  listers: SessionLister[];
  write: (output: string) => void;
  writeError: (output: string) => void;
  prompt: (question: string) => Promise<string>;
  isInteractive: () => boolean;
  isTerminal: () => boolean;
  setExitCode: (code: number) => void;
  platform: NodeJS.Platform;
  self: SelfInvocation;
  isFile: (file: string) => Promise<boolean>;
  catalog: (command: Command) => SessionCatalog;
  config: (command: Command) => ConfigStore;
  /** Wraps a command handler so that error messages cannot carry terminal controls. */
  action: <T extends unknown[]>(handler: (...args: T) => Promise<void>) => (...args: T) => Promise<void>;
}

/** The real terminal check behind `isTerminal`. Shared with the entry point, which decides what bare `mirante` does. */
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

// Also protects error messages containing filesystem paths or invalid user input.
export function terminalSafe(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Registers the global options and returns what every command needs, with the injected dependencies applied. */
export function createContext(program: Command, deps: CliDeps): CliContext {
  const cwd = deps.cwd ?? process.cwd();
  const dataFile = (name: string): string => path.join(deps.home ?? homedir(), ".mirante", name);
  program.option("--catalog <path>", "catalog file (default: ~/.mirante/catalog.json; relative to invocation directory)");
  program.option("--config <path>", "config file (default: ~/.mirante/config.json; relative to invocation directory; does not follow --catalog)");

  function resolveFile(override: string | undefined, name: string, label: string): string {
    if (override === "") throw new Error(`${label} path must not be empty`);
    return override !== undefined ? path.resolve(cwd, override) : dataFile(name);
  }

  return {
    deps, cwd,
    env: deps.env ?? process.env,
    listers: deps.listers ?? [createClaudeLister(), createCodexLister()],
    write: deps.write ?? ((output) => { process.stdout.write(output); }),
    writeError: deps.writeError ?? ((output) => { process.stderr.write(output); }),
    prompt: deps.prompt ?? ((question) => askLine(question, process.stdin, process.stderr)),
    isInteractive: deps.isInteractive ?? (() => Boolean(process.stdin.isTTY && process.stderr.isTTY)),
    isTerminal: deps.isTerminal ?? stdioIsTerminal,
    setExitCode: deps.setExitCode ?? ((code) => { process.exitCode = code; }),
    platform: deps.platform ?? process.platform,
    self: deps.self ?? { execPath: process.execPath, entry: process.argv[1], execArgv: process.execArgv },
    isFile: deps.isFile ?? isRegularFile,
    catalog: (command) => {
      const { catalog } = command.optsWithGlobals<{ catalog?: string }>();
      return new SessionCatalog(resolveFile(catalog, "catalog.json", "Catalog"), { ...deps, cwd });
    },
    config: (command) => {
      const { config } = command.optsWithGlobals<{ config?: string }>();
      return new ConfigStore(resolveFile(config, "config.json", "Config"), { now: deps.now, cwd });
    },
    action: (handler) => async (...args) => {
      try { await handler(...args); } catch (error) {
        throw new Error(terminalSafe(error instanceof Error ? error.message : String(error)), { cause: error });
      }
    },
  };
}
