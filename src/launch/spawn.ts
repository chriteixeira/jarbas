import { spawnSync } from "node:child_process";
import path from "node:path";
import type { ResumeCommand } from "./command.js";

/** How the native CLI ended. Only the exit code or signal: nothing the child printed is kept. */
export interface ChildOutcome {
  status: number | null;
  signal: NodeJS.Signals | null;
  /** True when the program could not be started at all. The reason is dropped: it can quote the path. */
  failed: boolean;
}

/**
 * The only place that starts a native CLI. It is a separate module so that `test/setup.ts` can
 * replace it, which makes an accidental real `claude`, `codex`, or `opencode` start in a test fail loudly.
 * It runs the absolute path that detection found, with an argument array, no shell, the inherited
 * terminal, and the unchanged environment, except in the one case where the command carries its own
 * (`ResumeCommand.env`, set only by `open-native`). It blocks until the child exits: with an asynchronous
 * spawn the parent keeps reading the terminal and steals the child's keystrokes.
 */
export function spawnNative(command: ResumeCommand): ChildOutcome {
  if (!path.isAbsolute(command.command)) throw new Error("spawnNative needs the absolute path of the program");
  const result = spawnSync(command.command, command.args, { cwd: command.cwd, stdio: "inherit", ...(command.env ? { env: command.env } : {}) });
  return { status: result.status, signal: result.signal, failed: result.error !== undefined };
}
