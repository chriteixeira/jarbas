import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { BoundedProcess } from "../../process/run-bounded.js";

/**
 * The only place that starts `opencode` for listing or for the exists check (`src/launch/spawn.ts` is
 * the only place that starts a native CLI for a session). It is a separate module so that
 * `test/setup.ts` can replace it, which makes an accidental real `opencode` start in a test fail loudly.
 * It runs the command directly with an argument array. There is no shell. The command must be the
 * absolute path that detection found: a bare name would be resolved by the operating system in its own
 * way, which could differ from what detection saw. It starts in the user's home directory, never in the
 * directory Mirante runs from, so a project's `opencode.json` is never read and no project is registered
 * by the start. stdin is closed (`ignore`): OpenCode's private server is tied to the command's own life,
 * not to anything Mirante holds. The environment is inherited unchanged.
 */
export function spawnOpencode(command: string, args: string[]): BoundedProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnOpencode needs the absolute path of the program");
  return spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], cwd: homedir() });
}
