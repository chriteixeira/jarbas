import { homedir } from "node:os";
import type { Command } from "commander";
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
import type { TuiData } from "../tui/app.js";
import { runTui } from "../tui/run.js";
import type { CliContext } from "./context.js";
import { syncNotices } from "./sync.js";

export const NOT_A_TERMINAL = "mirante tui needs an interactive terminal";
/** The no-consent hint inside the TUI. `tui` has no --no-sync, so unlike the `list` hint it does not mention it. */
export const TUI_HINT = "Discovery is off until you consent. Quit and run `mirante sync` to enable it.";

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
 * `mirante tui`, also what bare `mirante` runs on a terminal: syncs the same way `list` does, then
 * shows the session list until the user quits. Sync notices go to the status line, never to stderr,
 * because the screen owns the terminal. When the user opens a session with "quit Mirante after", the
 * native CLI runs here, after the screen has gone, and its exit code becomes Mirante's.
 */
export function registerTui(program: Command, context: CliContext): void {
  program.command("tui")
    .description("Open the session workspace screen: search sessions and open one in its native CLI. Needs an interactive terminal.")
    .action(context.action(async (_opts: unknown, command: Command) => {
      if (!context.isTerminal()) throw new Error(NOT_A_TERMINAL);
      // The start-up sync obeys the sync mode. `r` is an explicit request, so it syncs in manual mode too.
      const load = async (explicit: boolean): Promise<TuiData> => {
        const notices = await syncNotices(context, command, TUI_HINT, explicit);
        return { notices, entries: await context.catalog(command).list({ includeArchived: true }) };
      };
      const launcher: LauncherDeps = {
        listers: context.listers, spawn: context.deps.launchSpawn ?? spawnNative, detectTimeoutMs: context.deps.detectTimeoutMs,
      };
      const home = context.deps.home ?? homedir();
      const tmux = await detectTmux(context.env, () => detectCli(TMUX_PROGRAM, { env: context.env }), context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS);
      const { iterm, selfWords } = await detectIterm(context);
      const result = await (context.deps.runTui ?? runTui)({
        ...(await load(false)), reload: () => load(true), open: createOpener(launcher), prepare: createPreparer(launcher), home,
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
