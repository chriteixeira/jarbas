import { spawn } from "node:child_process";
import path from "node:path";
import { guardChild } from "./child-guard.js";

/** After this long tmux is killed and the open counts as failed. */
export const TMUX_TIMEOUT_MS = 3000;

/**
 * The only place that starts `tmux`. It is a separate module so that `test/setup.ts` can replace it,
 * which makes an accidental real tmux start in a test fail loudly. `argv[0]` must be the absolute path
 * that detection found. It runs with an argument array, no shell, and every stream ignored, so nothing
 * tmux prints is read or kept. Unlike `spawnNative` it is asynchronous, because the terminal stays with
 * Mirante: tmux only creates the window and exits, and the native CLI inside it is started by tmux.
 * It resolves true when tmux exited with code 0 and false for any other end: a non-zero code, a signal,
 * a start error, or the timeout (the child is killed then). While the child is alive a synchronous
 * `process.once("exit")` handler SIGKILLs it, and a SIGHUP or SIGTERM kills it and is then sent to Mirante
 * again (see `guardChild`). Only SIGKILL of Mirante can leave it running. The handlers are removed when the
 * child ends. It never rejects. It throws only for a non-absolute program.
 */
export function spawnTmux(argv: string[]): Promise<boolean> {
  const [program, ...args] = argv;
  if (program === undefined || !path.isAbsolute(program)) throw new Error("spawnTmux needs the absolute path of tmux");
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    let release: (() => void) | undefined;
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      release?.();
      resolve(ok);
    };
    try {
      const child = spawn(program, args, { stdio: "ignore" });
      // Mirante can quit while the child still runs. The guard kills it then (exit, SIGHUP, SIGTERM), so it
      // does not act after Mirante is gone; it is removed as soon as the child ends, so nothing piles up.
      release = guardChild(child);
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(false);
      }, TMUX_TIMEOUT_MS);
      child.once("error", () => { finish(false); });
      child.once("exit", (code) => { finish(code === 0); });
    } catch {
      finish(false);
    }
  });
}
