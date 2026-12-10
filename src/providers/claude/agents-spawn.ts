import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { BoundedProcess } from "../../process/run-bounded.js";

/**
 * The only place that starts `claude agents --json`, the running-sessions read of the terminal UI, and it starts exactly that. It is a separate
 * module so that `test/setup.ts` can replace it, which makes an accidental real `claude` start in a test fail loudly. The command must be the
 * absolute path that detection found (a bare name would be resolved by the operating system in its own way). There is no shell and the argument
 * array is fixed. It starts in the user's home directory, never in the directory Jarbas runs from. stdin is closed, stdout and stderr are pipes
 * (the caller caps stdout and discards stderr), and the environment is inherited unchanged.
 */
export function spawnClaudeAgents(command: string): BoundedProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnClaudeAgents needs the absolute path of the program");
  return spawn(command, ["agents", "--json"], { stdio: ["ignore", "pipe", "pipe"], cwd: homedir() });
}
