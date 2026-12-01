import { guardChild } from "./child-guard.js";
import type { GuardHook } from "./child-guard.js";

/** The part of a child process that `runDetached` uses. A real child process satisfies it. Every stream of the child is ignored. */
export interface DetachedProcess {
  kill(signal?: NodeJS.Signals): boolean;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit", listener: (code: number | null) => void): unknown;
}

/** `ok` is exit code 0, `timeout` is a child that had to be killed, `failed` is every other end (a non-zero code, a signal, a start error). */
export type DetachedOutcome = "ok" | "failed" | "timeout";

/**
 * Supervises a child that Mirante only waits for: the terminal stays with Mirante and the child's streams are
 * ignored, so nothing it prints is read or kept (tmux creates a window, osascript asks iTerm2 for a tab).
 * `start` is the caller's spawn call, so each caller's spawn module stays the only place that starts its program.
 * While the child lives `guardChild` kills it on exit, SIGHUP, and SIGTERM, and the handlers are removed when it ends.
 * After `timeoutMs` the child gets SIGKILL (no SIGTERM, no grace) and the outcome is `timeout` at once: the exit
 * that follows does not turn it into a failure. Resolves once and never rejects: a start that throws is `failed`.
 */
export function runDetached(start: () => DetachedProcess, timeoutMs: number, processHook: GuardHook = process): Promise<DetachedOutcome> {
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    let release: (() => void) | undefined;
    let settled = false;
    const finish = (outcome: DetachedOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      release?.();
      resolve(outcome);
    };
    try {
      const child = start();
      // Mirante can quit while the child still runs. The guard kills it then (exit, SIGHUP, SIGTERM), so it
      // does not act after Mirante is gone; it is removed as soon as the child ends, so nothing piles up.
      release = guardChild(child, processHook);
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish("timeout");
      }, timeoutMs);
      child.once("error", () => { finish("failed"); });
      child.once("exit", (code) => { finish(code === 0 ? "ok" : "failed"); });
    } catch {
      finish("failed");
    }
  });
}
