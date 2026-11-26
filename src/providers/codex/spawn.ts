import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { AppServerProcess } from "./app-server.js";

/**
 * The only place that starts the codex app-server (`src/launch/spawn.ts` is the only place that
 * starts a native CLI for a session). It is a separate module so that `test/setup.ts`
 * can replace it, which makes an accidental real `codex` start in a test fail loudly.
 * It runs the command directly with an argument array. There is no shell. The command must be
 * the absolute path that detection found: a bare name would be resolved by the operating system
 * in its own way, which could differ from what detection saw. It starts in the user's home directory,
 * never in the directory Mirante was run from, so a project that Mirante happens to be run inside
 * cannot influence the app-server through project-level files.
 */
export function spawnCodex(command: string, args: string[]): AppServerProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnCodex needs the absolute path of the program");
  return spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], cwd: homedir() });
}
