import { spawn } from "node:child_process";
import path from "node:path";
import type { BoundedProcess } from "../process/run-bounded.js";

/**
 * The only place that starts `ps`, and it starts exactly `ps -o tty= -p <pid>`, the terminal of one process. It is a separate module so that
 * `test/setup.ts` can replace it, which makes an accidental real `ps` in a test fail loudly. The command must be the absolute path that detection
 * found, and `pid` a positive safe integer; anything else throws before a start. There is no shell. stdin is closed, stdout and stderr are pipes
 * (the caller caps stdout and discards stderr), and the environment is inherited unchanged.
 */
export function spawnPs(command: string, pid: number): BoundedProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnPs needs the absolute path of the program");
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("spawnPs needs a positive process ID");
  return spawn(command, ["-o", "tty=", "-p", String(pid)], { stdio: ["ignore", "pipe", "pipe"] });
}
