import { spawn } from "node:child_process";
import path from "node:path";
import { runDetached } from "../process/detached.js";
import type { OsascriptOutcome } from "./iterm.js";

/**
 * After this long osascript is killed and the open counts as timed out. The first run asks macOS for
 * the Automation permission and waits for the user's answer, which is the usual reason it hangs.
 */
export const OSASCRIPT_TIMEOUT_MS = 10_000;

/**
 * The only place that starts `osascript`. It is a separate module so that `test/setup.ts` can replace
 * it, which makes an accidental real Apple Event in a test fail loudly. `argv[0]` must be an absolute
 * path. It runs with an argument array, no shell, and every stream ignored, so nothing osascript prints
 * (AppleScript error text included) is read or kept. It is asynchronous because the terminal stays with
 * Mirante: iTerm2 starts the new session, not Mirante. It resolves "ok" for exit code 0, "timeout" when
 * it had to be killed after `OSASCRIPT_TIMEOUT_MS`, and "failed" for any other end (a non-zero code, a
 * signal, a start error). The supervision is `runDetached`: while the child lives `guardChild` kills it on
 * exit, SIGHUP, and SIGTERM, so a call still waiting on a permission prompt does not open a tab after
 * Mirante is gone (only SIGKILL of Mirante can leave it running), and the timeout goes straight to SIGKILL.
 * It never rejects. It throws only for a non-absolute program.
 */
export function spawnOsascript(argv: string[]): Promise<OsascriptOutcome> {
  const [program, ...args] = argv;
  if (program === undefined || !path.isAbsolute(program)) throw new Error("spawnOsascript needs the absolute path of osascript");
  return runDetached(() => spawn(program, args, { stdio: "ignore" }), OSASCRIPT_TIMEOUT_MS);
}
