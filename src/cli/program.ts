import { Command } from "commander";
import { registerSessions } from "./sessions.js";
import type { SessionsDeps } from "./sessions.js";

/**
 * Builds the CLI. The root command has no action, so an unknown word is reported
 * as an unknown command. Pass a pre-configured `root` (for example one with
 * exitOverride or captured output) to apply those settings to every subcommand.
 */
export function createProgram(deps: SessionsDeps = {}, root: Command = new Command()): Command {
  root
    .name("mirante")
    .description("Session workspace for native coding-agent CLIs. Early release: metadata catalog with Claude Code discovery.")
    .version("0.0.0");
  registerSessions(root, deps);
  return root;
}
