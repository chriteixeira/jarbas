import { spawn } from "node:child_process";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

/**
 * The part of the started `claude` that the Claude Agent SDK and Jarbas use: its stdin and stdout (the SDK's control protocol), its state, `kill`,
 * and its `exit` and `error` events. A real child process satisfies it, and so does the SDK's `SpawnedProcess` contract. It has no stderr: stderr
 * is not even opened.
 */
export interface ClaudeProcess {
  stdin: Writable;
  stdout: Readable;
  readonly killed: boolean;
  readonly exitCode: number | null;
  readonly signalCode?: NodeJS.Signals | null;
  kill(signal: NodeJS.Signals): boolean;
  on(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  on(event: "error", listener: (error: Error) => void): this;
  once(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  once(event: "error", listener: (error: Error) => void): this;
  off(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  off(event: "error", listener: (error: Error) => void): this;
}

/** Starts `claude` for the account read: the absolute program, its arguments, the working directory, and the environment the SDK passes. */
export type ClaudeSpawn = (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => ClaudeProcess;

/**
 * The only place that starts `claude` for the account read on Claude Code's overview (`src/launch/spawn.ts` starts it to open a session, and
 * `src/inventory/spawn.ts` for `--version`). It is a separate module so that `test/setup.ts` can replace it, which makes an accidental real
 * `claude` start in a test fail loudly. The Claude Agent SDK calls it through its `spawnClaudeCodeProcess` option, so the SDK never starts a
 * program of its own.
 *
 * It runs the command directly with an argument array (the SDK's flags). There is no shell. The command must be the absolute path that detection
 * found, and the working directory an absolute one (the user's home, never the directory Jarbas runs in). stderr is not opened (`ignore`): it can
 * quote the account or the provider's errors and is never read, by Jarbas or by the SDK.
 */
export function spawnClaude(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ClaudeProcess {
  if (!path.isAbsolute(command)) throw new Error("spawnClaude needs the absolute path of the program");
  if (!path.isAbsolute(cwd)) throw new Error("spawnClaude needs an absolute working directory");
  return spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], cwd, env, windowsHide: true });
}
