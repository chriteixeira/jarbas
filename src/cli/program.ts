import { Command } from "commander";
import { MIRANTE_VERSION } from "../version.js";
import { registerSessions } from "./sessions.js";
import type { SessionsDeps } from "./sessions.js";

/** Global options that take a value. They may come before the command, so bare `mirante --catalog x` has no command. */
const GLOBAL_VALUE_OPTIONS = ["--catalog", "--config"];
/** `tui` options that take a value, and its flags. Bare `mirante --global` and `mirante --path x` mean `tui` with them. */
const TUI_VALUE_OPTIONS = ["--path"];
const TUI_FLAGS = ["--global"];

/** The words of `args` split by who owns them: the global options (with their values) and the `tui` options. */
interface EntryWords {
  global: string[];
  tui: string[];
}

/** Who owns an option that takes a value, given as `--name` or `--name=value`. */
function valueOptionOwner(arg: string): keyof EntryWords | undefined {
  const named = (options: string[]): boolean => options.some((option) => arg === option || arg.startsWith(`${option}=`));
  if (named(GLOBAL_VALUE_OPTIONS)) return "global";
  return named(TUI_VALUE_OPTIONS) ? "tui" : undefined;
}

/** The words of `args` split by owner, and whether a `tui` value option at the end is missing its value. */
interface SplitWords extends EntryWords {
  missingValue: boolean;
}

/**
 * Splits `args` when it holds only global options and `tui` options with their values: no command, no other
 * flag. Undefined otherwise. A global option at the end has no value: it is left to Commander to report,
 * and the command is not added (`tui` would become its value). A `tui` option at the end gets its command in
 * front, so Commander reports the missing value of that option, and `missingValue` says so.
 */
function splitEntryWords(args: string[]): SplitWords | undefined {
  const words: SplitWords = { global: [], tui: [], missingValue: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (TUI_FLAGS.includes(arg)) {
      words.tui.push(arg);
      continue;
    }
    const owner = valueOptionOwner(arg);
    if (!owner) return undefined;
    words[owner].push(arg);
    if (arg.includes("=")) continue;
    if (index + 1 < args.length) {
      index += 1;
      words[owner].push(args[index] ?? "");
    } else if (owner === "global") {
      return undefined;
    } else {
      words.missingValue = true;
    }
  }
  return words;
}

/**
 * What the entry point parses, given the user's arguments. Without a command, a terminal opens the
 * TUI and anything else gets the help text (undefined), except that a `tui` option without its value
 * (`mirante --path`) always reaches Commander, so the missing-argument error is reported on or off a terminal. `tui` is put after the global options
 * (`--catalog`, `--config`) and before the `tui` options (`--global`, `--path`), because Commander does
 * not accept an option of a command in front of the command: `mirante --global` runs `mirante tui --global`.
 * Arguments with a command or any other flag are returned unchanged, so `mirante bogus` is still
 * reported as an unknown command.
 */
export function entryArgs(args: string[], terminal: boolean): string[] | undefined {
  const words = splitEntryWords(args);
  if (!words) return args;
  return terminal || words.missingValue ? [...words.global, "tui", ...words.tui] : undefined;
}

/**
 * Builds the CLI. The root command has no action, so an unknown word is reported
 * as an unknown command. Pass a pre-configured `root` (for example one with
 * exitOverride or captured output) to apply those settings to every subcommand.
 */
export function createProgram(deps: SessionsDeps = {}, root: Command = new Command()): Command {
  root
    .name("mirante")
    .description("Session workspace for native coding-agent CLIs: a metadata catalog with Claude Code, Codex, and OpenCode discovery, and a TUI that opens sessions in their native CLI. Run without a command on a terminal to open the TUI.")
    .version(MIRANTE_VERSION);
  registerSessions(root, deps);
  return root;
}
