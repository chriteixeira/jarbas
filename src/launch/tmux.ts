import path from "node:path";
import { detectWithTimeout } from "../providers/cli-detect.js";
import type { CliDetection } from "../providers/types.js";
import type { ResumeCommand } from "./command.js";

/** Where a new tmux pane goes: a window of its own, or a split of the current pane. */
type TmuxMode = "window" | "split";

/** The two environment values that say Mirante runs inside tmux. Passed in, never read from `process.env` here. */
export interface TmuxEnv {
  TMUX?: string;
  TMUX_PANE?: string;
}

/** Whether a new window or split can be made now: what to start it with, or the fixed reason it cannot. */
export type TmuxAvailability =
  | {
    available: true;
    /** Absolute path of tmux, for spawning only. Never shown. */
    tmuxPath: string;
    /** The validated `TMUX_PANE`. */
    pane: string;
  }
  | { available: false; reason: string };

/** Starts tmux with the full argument array (the program first) and resolves true when it exited with code 0. Never rejects. */
export type TmuxSpawn = (argv: string[]) => Promise<boolean>;

/** Opens an already checked command in a new tmux window or split and resolves with one fixed status line. Never throws. */
export type OpenInTmux = (command: ResumeCommand, mode: TmuxMode) => Promise<string>;

/** Fixed texts. They never carry a path, a session ID, or anything tmux printed. */
export const TMUX_TEXTS = {
  notInside: "not inside tmux",
  notFound: "tmux not found",
  opened: (mode: TmuxMode): string => `Opened in a new tmux ${mode}.`,
  failed: (mode: TmuxMode): string => `Cannot open in tmux: the new ${mode} could not be created.`,
} as const;

/** The program name tmux is found under on PATH. */
export const TMUX_PROGRAM = "tmux";
/** The name of a new tmux window. */
const TMUX_WINDOW_NAME = "mirante";

const PANE_ID = /^%\d+$/;

/** True when `TMUX` is set and not empty and `TMUX_PANE` is a pane ID such as `%12`. */
export function insideTmux(env: TmuxEnv): boolean {
  return env.TMUX !== undefined && env.TMUX !== "" && env.TMUX_PANE !== undefined && PANE_ID.test(env.TMUX_PANE);
}

/**
 * Decides whether the tmux targets can be used. Pure: the environment values and the detection result
 * come in as arguments. The environment is checked first, so outside tmux the reason is "not inside tmux"
 * whatever the detection says. Detection must have found an absolute path.
 */
export function tmuxAvailability(env: TmuxEnv, detection: CliDetection): TmuxAvailability {
  if (!insideTmux(env) || env.TMUX_PANE === undefined) return { available: false, reason: TMUX_TEXTS.notInside };
  if (detection.cli !== "found" || detection.path === undefined || !path.isAbsolute(detection.path)) {
    return { available: false, reason: TMUX_TEXTS.notFound };
  }
  return { available: true, tmuxPath: detection.path, pane: env.TMUX_PANE };
}

/**
 * The availability with the detection run for real: only when the environment says Mirante is inside
 * tmux, and under the same timeout as every other detection (a throw or a timeout counts as not found).
 */
export async function detectTmux(env: TmuxEnv, detect: () => Promise<CliDetection>, timeoutMs: number): Promise<TmuxAvailability> {
  const detection = insideTmux(env) ? await detectWithTimeout(detect, timeoutMs) : { cli: "not-found" } satisfies CliDetection;
  return tmuxAvailability(env, detection);
}

/**
 * tmux reads a trailing semicolon of an argument as the end of the command, so `abc;` would arrive as
 * `abc`. Writing `\;` makes it part of the argument.
 */
export function escArg(argument: string): string {
  return argument.endsWith(";") ? `${argument.slice(0, -1)}\\;` : argument;
}

/** The `-c` value: tmux expands formats in it (`#{host}`), so every `#` is doubled, then the semicolon rule applies. */
export function escDir(directory: string): string {
  return escArg(directory.replaceAll("#", "##"));
}

/**
 * The full tmux command line (tmux first) that starts `command` in a new window of the session of
 * `TMUX_PANE`, or in a split of `tmux.pane`, in the command's folder. The program and its arguments follow `--` as separate arguments, which tmux
 * runs directly with no shell, but only when there are at least two of them: with one, tmux hands it to a
 * shell. Every resume command has an argument after the program, and this refuses (throws) otherwise.
 * No `-d`: the user lands in the new window or pane.
 */
export function tmuxArgv(mode: TmuxMode, tmux: { tmuxPath: string; pane: string }, command: ResumeCommand): string[] {
  const program = [command.command, ...command.args].map(escArg);
  if (program.length < 2) throw new Error("tmux needs the program and at least one argument to skip the shell");
  // new-window takes no pane as target (tmux 3.6a: "can't specify pane here"), and a window target needs -a
  // ("index in use"). Without -t tmux finds the session from TMUX_PANE in its environment, which Mirante
  // passes on unchanged and which the availability check has validated.
  const where = mode === "window"
    ? ["new-window", "-n", TMUX_WINDOW_NAME]
    : ["split-window", "-h", "-t", tmux.pane];
  return [tmux.tmuxPath, ...where, "-c", escDir(command.cwd), "--", ...program];
}

/**
 * Builds the opener for the tmux targets. It only builds the argument array and passes it to the injected
 * spawn: it starts nothing itself. Any failure (not available, too few arguments, a spawn that throws or
 * reports failure) gives the same fixed text, and what tmux printed is never seen.
 */
export function createTmuxOpener(tmux: TmuxAvailability, spawn: TmuxSpawn): OpenInTmux {
  return async (command, mode) => {
    if (!tmux.available) return TMUX_TEXTS.failed(mode);
    try {
      return (await spawn(tmuxArgv(mode, tmux, command))) ? TMUX_TEXTS.opened(mode) : TMUX_TEXTS.failed(mode);
    } catch {
      return TMUX_TEXTS.failed(mode);
    }
  };
}
