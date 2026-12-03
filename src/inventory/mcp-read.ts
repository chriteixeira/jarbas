import path from "node:path";
import type { Provider } from "../catalog/catalog.js";
import type { FileRead, ReadConfigFile } from "./config-file.js";
import { claudeServers } from "./mcp-claude.js";
import { codexServers } from "./mcp-codex.js";
import type { McpServer } from "./mcp-entries.js";

/** The most bytes of `.claude.json` that are read. A larger file is `unreadable`. */
export const CLAUDE_MAX_BYTES = 32 * 1024 * 1024;
/** The most bytes of Codex's `config.toml` that are read. A larger file is `unreadable`. */
export const CODEX_MAX_BYTES = 1024 * 1024;

/** The providers whose MCP config file Mirante can read, in the order of the block. */
export const MCP_PROVIDERS: readonly Provider[] = ["claude-code", "codex"];

/** What one config file came to: its servers (maybe none), no file, a file that could not be used, or `off`: not opened, because its CLI is not checked in the setup. Never an error text. */
export type McpFileResult = { state: "servers"; servers: McpServer[] } | { state: "no-file" } | { state: "unreadable" } | { state: "off" };

/** The two files, read. */
export interface McpRead {
  claude: McpFileResult;
  codex: McpFileResult;
}

/** What the probe reports for the MCP block. `not-checked` is no CLI being allowed (the feature or every CLI is unchecked in the setup): no file was opened. */
export type McpResult = { state: "not-checked" } | ({ state: "read" } & McpRead);

/** The result for a probe that failed: both files count as unreadable. */
export const MCP_UNREADABLE: McpResult = { state: "read", claude: { state: "unreadable" }, codex: { state: "unreadable" } };

export interface McpLocations {
  claude: string;
  codex: string;
}

/** A location variable counts only when it is set to an absolute path. An empty or relative value is ignored. */
export function absoluteDirectory(value: string | undefined): string | undefined {
  return value !== undefined && value !== "" && path.isAbsolute(value) ? value : undefined;
}

/**
 * The only two files the inventory ever opens. Claude Code: `.claude.json` in `CLAUDE_CONFIG_DIR` (the variable relocates
 * that file too) or in the home directory. Codex: `config.toml` in `CODEX_HOME` or in `.codex` of the home directory.
 * Nothing else of the environment is read.
 */
export function mcpLocations(home: string, env: NodeJS.ProcessEnv): McpLocations {
  return {
    claude: path.join(absoluteDirectory(env["CLAUDE_CONFIG_DIR"]) ?? home, ".claude.json"),
    codex: path.join(absoluteDirectory(env["CODEX_HOME"]) ?? path.join(home, ".codex"), "config.toml"),
  };
}

export interface McpReadDeps {
  home: string;
  env: NodeJS.ProcessEnv;
  read: ReadConfigFile;
  /** The providers whose file may be opened (the CLI and Read MCP servers are both checked). The file of any other is `off` and is never opened. */
  allowed: ReadonlySet<Provider>;
}

async function readOne(read: ReadConfigFile, allowed: boolean, file: string, maxBytes: number, parse: (text: string) => McpServer[] | undefined): Promise<McpFileResult> {
  if (!allowed) return { state: "off" };
  try {
    const outcome: FileRead = await read(file, maxBytes);
    if (outcome.state === "missing") return { state: "no-file" };
    if (outcome.state === "unreadable") return { state: "unreadable" };
    const servers = parse(outcome.text);
    return servers === undefined ? { state: "unreadable" } : { state: "servers", servers };
  } catch {
    return { state: "unreadable" }; // The reason is dropped: it can name the path.
  }
}

/**
 * Reads the files of the allowed providers and returns their MCP servers; the file of a provider that is not allowed is not opened. The
 * files are read in parallel and never rejected, and neither the text nor a path is kept.
 */
export async function readMcpServers({ home, env, read, allowed }: McpReadDeps): Promise<McpRead> {
  const locations = mcpLocations(home, env);
  const [claude, codex] = await Promise.all([
    readOne(read, allowed.has("claude-code"), locations.claude, CLAUDE_MAX_BYTES, claudeServers),
    readOne(read, allowed.has("codex"), locations.codex, CODEX_MAX_BYTES, codexServers),
  ]);
  return { claude, codex };
}
