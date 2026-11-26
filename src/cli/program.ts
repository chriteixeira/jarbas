import { Command } from "commander";
import { registerSessions } from "./sessions.js";
import type { SessionsDeps } from "./sessions.js";

/** Global options that take a value. They may come before the command, so bare `mirante --catalog x` has no command. */
const GLOBAL_VALUE_OPTIONS = ["--catalog", "--config"];

/** True when `args` holds only global options with their values: no command, no other flag. */
function onlyGlobalOptions(args: string[]): boolean {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (GLOBAL_VALUE_OPTIONS.includes(arg)) {
      // A value option at the end has no value: leave it to Commander to report.
      if (index + 1 >= args.length) return false;
      index += 1;
      continue;
    }
    if (GLOBAL_VALUE_OPTIONS.some((option) => arg.startsWith(`${option}=`))) continue;
    return false;
  }
  return true;
}

/**
 * What the entry point parses, given the user's arguments. Without a command, a terminal opens the
 * TUI (`tui` is appended, so `--catalog` and `--config` still apply) and anything else gets the help
 * text (undefined). Arguments with a command or any other flag are returned unchanged, so
 * `mirante bogus` is still reported as an unknown command.
 */
export function entryArgs(args: string[], terminal: boolean): string[] | undefined {
  if (!onlyGlobalOptions(args)) return args;
  return terminal ? [...args, "tui"] : undefined;
}

/**
 * Builds the CLI. The root command has no action, so an unknown word is reported
 * as an unknown command. Pass a pre-configured `root` (for example one with
 * exitOverride or captured output) to apply those settings to every subcommand.
 */
export function createProgram(deps: SessionsDeps = {}, root: Command = new Command()): Command {
  root
    .name("mirante")
    .description("Session workspace for native coding-agent CLIs: a metadata catalog with Claude Code and Codex discovery, and a TUI that opens sessions in their native CLI. Run without a command on a terminal to open the TUI.")
    .version("0.0.0");
  registerSessions(root, deps);
  return root;
}
