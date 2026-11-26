import { homedir } from "node:os";
import type { Command } from "commander";
import { createOpener } from "../launch/open.js";
import { spawnNative } from "../launch/spawn.js";
import type { TuiData } from "../tui/app.js";
import { runTui } from "../tui/run.js";
import type { CliContext } from "./context.js";
import { syncNotices } from "./sync.js";

export const NOT_A_TERMINAL = "mirante tui needs an interactive terminal";
/** The no-consent hint inside the TUI. `tui` has no --no-sync, so unlike the `list` hint it does not mention it. */
export const TUI_HINT = "Discovery is off until you consent. Quit and run `mirante sync` to enable it.";

/**
 * `mirante tui`, also what bare `mirante` runs on a terminal: syncs the same way `list` does, then
 * shows the session list until the user quits. Sync notices go to the status line, never to stderr,
 * because the screen owns the terminal.
 */
export function registerTui(program: Command, context: CliContext): void {
  program.command("tui")
    .description("Open the session workspace screen: search sessions and open one in its native CLI. Needs an interactive terminal.")
    .action(context.action(async (_opts: unknown, command: Command) => {
      if (!context.isTerminal()) throw new Error(NOT_A_TERMINAL);
      const load = async (): Promise<TuiData> => {
        const notices = await syncNotices(context, command, TUI_HINT);
        return { notices, entries: await context.catalog(command).list({ includeArchived: true }) };
      };
      const open = createOpener({
        listers: context.listers, spawn: context.deps.launchSpawn ?? spawnNative, detectTimeoutMs: context.deps.detectTimeoutMs,
      });
      const home = context.deps.home ?? homedir();
      await (context.deps.runTui ?? runTui)({ ...(await load()), reload: load, open, home });
    }));
}
