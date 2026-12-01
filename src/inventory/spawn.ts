import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { OpencodeProcess } from "../providers/opencode/run.js";

/**
 * The only place that starts a program for the inventory, and it starts exactly one thing: `<program>
 * --version`. It is a separate module so that `test/setup.ts` can replace it, which makes an accidental
 * real `claude`, `codex`, or `opencode` start in a test fail loudly. The command must be the absolute
 * path that detection found (a bare name would be resolved by the operating system in its own way). There
 * is no shell and the argument array is fixed. It starts in the user's home directory, never in the
 * directory Mirante runs from. stdin is closed, stdout and stderr are pipes (the caller caps stdout and
 * discards stderr), and the environment is inherited unchanged.
 */
export function spawnVersion(command: string): OpencodeProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnVersion needs the absolute path of the program");
  return spawn(command, ["--version"], { stdio: ["ignore", "pipe", "pipe"], cwd: homedir() });
}
