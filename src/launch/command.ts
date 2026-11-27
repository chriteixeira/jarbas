import path from "node:path";
import { nativeIdSchema } from "../catalog/catalog.js";
import type { CatalogEntry, Provider } from "../catalog/catalog.js";

/** Everything needed to start a native CLI: the program, its arguments as an array, and the folder to start in. */
export interface ResumeCommand {
  /** Absolute path of the program, as found by CLI detection. Never a bare name such as "claude". */
  command: string;
  args: string[];
  cwd: string;
  /**
   * The whole environment to start the program with, only when it must differ from Mirante's own. Only
   * `open-native` sets it, to its own environment with `PATH` replaced (see `NativeRequest.pathEnv`).
   * Left out, the child inherits the environment untouched.
   */
  env?: NodeJS.ProcessEnv;
}

/** The parts of a catalog entry that a resume command needs. A whole entry fits, and so does a request rebuilt by `open-native`. */
export type ResumeTarget = Pick<CatalogEntry, "provider" | "nativeSessionId" | "projectPath" | "missing">;

/** The program name each provider's CLI is found under on PATH. Fixed text, safe to show. */
export const CLI_NAMES: Record<Provider, string> = { "claude-code": "claude", codex: "codex", opencode: "opencode" };

/** Refusal texts. Fixed, and never carry a path or a session ID. */
export const REFUSALS = {
  missing: "Cannot open: this session is marked missing. Run `mirante sync` again.",
  invalidId: "Cannot open: the session ID is not valid.",
  notAbsolute: "Cannot open: the program path is not absolute.",
} as const;

/**
 * The arguments that resume a session, per provider. OpenCode gets `--standalone` so that its screen uses a
 * private server of its own instead of starting OpenCode's background service, which would outlive Mirante.
 */
const RESUME_ARGS: Record<Provider, (id: string) => string[]> = {
  "claude-code": (id) => ["--resume", id],
  codex: (id) => ["resume", id],
  opencode: (id) => ["--session", id, "--standalone"],
};

/**
 * Builds the command that resumes a session in its native CLI. A plain function: it starts nothing.
 * Claude Code gets `--resume <id>`, Codex `resume <id>`, OpenCode `--session <id> --standalone`, and nothing else is ever added. It starts in
 * the entry's project directory. Throws an Error with a fixed `REFUSALS` text when the program path is
 * not absolute, the session ID fails the catalog's ID rules (which refuse a leading `-`), or the entry
 * is marked missing.
 */
export function resumeCommand(entry: ResumeTarget, cliPath: string): ResumeCommand {
  if (entry.missing) throw new Error(REFUSALS.missing);
  if (!path.isAbsolute(cliPath)) throw new Error(REFUSALS.notAbsolute);
  if (!nativeIdSchema.safeParse(entry.nativeSessionId).success) throw new Error(REFUSALS.invalidId);
  return { command: cliPath, args: RESUME_ARGS[entry.provider](entry.nativeSessionId), cwd: entry.projectPath };
}
