import { spawn } from "node:child_process";
import path from "node:path";
import { runDetached } from "../process/detached.js";
import type { BoundedProcess } from "../process/run-bounded.js";

/** After this long tmux is killed and the open counts as failed. */
const TMUX_TIMEOUT_MS = 3000;

/**
 * The only place that starts `tmux`. It is a separate module so that `test/setup.ts` can replace it,
 * which makes an accidental real tmux start in a test fail loudly. `argv[0]` must be the absolute path
 * that detection found. It runs with an argument array, no shell, and every stream ignored, so nothing
 * tmux prints is read or kept. Unlike `spawnNative` it is asynchronous, because the terminal stays with
 * Jarbas: tmux only creates the window and exits, and the native CLI inside it is started by tmux.
 * It resolves true when tmux exited with code 0 and false for any other end: a non-zero code, a signal,
 * a start error, or the timeout (the child is killed then). The supervision (the timeout, `guardChild`
 * while the child lives) is `runDetached`. It never rejects. It throws only for a non-absolute program.
 */
export function spawnTmux(argv: string[]): Promise<boolean> {
  const [program, ...args] = argv;
  if (program === undefined || !path.isAbsolute(program)) throw new Error("spawnTmux needs the absolute path of tmux");
  return runDetached(() => spawn(program, args, { stdio: "ignore" }), TMUX_TIMEOUT_MS).then((outcome) => outcome === "ok");
}

/**
 * The one read of tmux, in the same module as `spawnTmux`: it starts exactly `tmux list-panes -a -F "#{pane_tty} #{pane_id}"` and nothing else,
 * for `runBounded` (which caps stdout, discards stderr, and stops the child on its deadline). The command must be the absolute path that detection
 * found. There is no shell. stdin is closed and the environment is inherited unchanged, so tmux answers for the server Jarbas runs in.
 */
export function spawnTmuxPanes(command: string): BoundedProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnTmuxPanes needs the absolute path of tmux");
  return spawn(command, ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"], { stdio: ["ignore", "pipe", "pipe"] });
}
