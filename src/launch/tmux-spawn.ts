import { spawn } from "node:child_process";
import path from "node:path";
import { runDetached } from "../process/detached.js";

/** After this long tmux is killed and the open counts as failed. */
export const TMUX_TIMEOUT_MS = 3000;

/**
 * The only place that starts `tmux`. It is a separate module so that `test/setup.ts` can replace it,
 * which makes an accidental real tmux start in a test fail loudly. `argv[0]` must be the absolute path
 * that detection found. It runs with an argument array, no shell, and every stream ignored, so nothing
 * tmux prints is read or kept. Unlike `spawnNative` it is asynchronous, because the terminal stays with
 * Mirante: tmux only creates the window and exits, and the native CLI inside it is started by tmux.
 * It resolves true when tmux exited with code 0 and false for any other end: a non-zero code, a signal,
 * a start error, or the timeout (the child is killed then). The supervision (the timeout, `guardChild`
 * while the child lives) is `runDetached`. It never rejects. It throws only for a non-absolute program.
 */
export function spawnTmux(argv: string[]): Promise<boolean> {
  const [program, ...args] = argv;
  if (program === undefined || !path.isAbsolute(program)) throw new Error("spawnTmux needs the absolute path of tmux");
  return runDetached(() => spawn(program, args, { stdio: "ignore" }), TMUX_TIMEOUT_MS).then((outcome) => outcome === "ok");
}
