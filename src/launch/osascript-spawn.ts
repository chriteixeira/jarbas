import { spawn } from "node:child_process";
import path from "node:path";
import { runDetached } from "../process/detached.js";
import type { BoundedProcess } from "../process/run-bounded.js";
import { OSASCRIPT_TIMEOUT_MS, itermSelectArgs } from "./iterm.js";
import type { OsascriptOutcome } from "./iterm.js";

/**
 * The only place that starts `osascript`. It is a separate module so that `test/setup.ts` can replace
 * it, which makes an accidental real Apple Event in a test fail loudly. `argv[0]` must be an absolute
 * path. It runs with an argument array, no shell, and every stream ignored, so nothing osascript prints
 * (AppleScript error text included) is read or kept. It is asynchronous because the terminal stays with
 * Jarbas: iTerm2 starts the new session, not Jarbas. It resolves "ok" for exit code 0, "timeout" when
 * it had to be killed after `OSASCRIPT_TIMEOUT_MS`, and "failed" for any other end (a non-zero code, a
 * signal, a start error). The supervision is `runDetached`: while the child lives `guardChild` kills it on
 * exit, SIGHUP, and SIGTERM, so a call still waiting on a permission prompt does not open a tab after
 * Jarbas is gone (only SIGKILL of Jarbas can leave it running), and the timeout goes straight to SIGKILL.
 * It never rejects. It throws only for a non-absolute program.
 */
export function spawnOsascript(argv: string[]): Promise<OsascriptOutcome> {
  const [program, ...args] = argv;
  if (program === undefined || !path.isAbsolute(program)) throw new Error("spawnOsascript needs the absolute path of osascript");
  return runDetached(() => spawn(program, args, { stdio: "ignore" }), OSASCRIPT_TIMEOUT_MS);
}

/**
 * The one read of osascript, in the same module as `spawnOsascript`: it starts exactly the fixed select script (`itermSelectArgs`) for the
 * terminal `tty` and the session ID `own`, and nothing else, for `runBounded` (which caps stdout, discards stderr, and stops the child on its
 * deadline). The command must be an absolute path, and `tty` and `own` must pass `itermSelectArgs`'s checks, or it throws before a start. There
 * is no shell. stdin is closed, stdout and stderr are pipes, and the environment is inherited unchanged.
 */
export function spawnOsascriptSelect(command: string, tty: string, own: string): BoundedProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnOsascriptSelect needs the absolute path of osascript");
  return spawn(command, itermSelectArgs(tty, own), { stdio: ["ignore", "pipe", "pipe"] });
}
