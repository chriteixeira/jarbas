import { describe, expect, it, vi } from "vitest";
import type { FileRead, ReadConfigFile } from "./config-file.js";
import { CLAUDE_MAX_BYTES, CODEX_MAX_BYTES, mcpLocations, readMcpServers } from "./mcp-read.js";

const HOME = "/fake/home";

describe("mcpLocations", () => {
  it.each([
    ["no variable", {}, "/fake/home/.claude.json", "/fake/home/.codex/config.toml"],
    ["absolute variables", { CLAUDE_CONFIG_DIR: "/c/claude", CODEX_HOME: "/c/codex" }, "/c/claude/.claude.json", "/c/codex/config.toml"],
    ["empty variables", { CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" }, "/fake/home/.claude.json", "/fake/home/.codex/config.toml"],
    ["relative variables, which are ignored", { CLAUDE_CONFIG_DIR: "rel/claude", CODEX_HOME: "./codex" }, "/fake/home/.claude.json", "/fake/home/.codex/config.toml"],
    ["only one variable", { CODEX_HOME: "/c/codex" }, "/fake/home/.claude.json", "/c/codex/config.toml"],
    ["variables that do not belong: XDG_CONFIG_HOME, HOME", { XDG_CONFIG_HOME: "/x", HOME: "/other" }, "/fake/home/.claude.json", "/fake/home/.codex/config.toml"],
  ])("with %s", (_name, env, claude, codex) => {
    expect(mcpLocations(HOME, env)).toEqual({ claude, codex });
  });
});

describe("readMcpServers", () => {
  /** A fake read over a map of file to outcome. It records every path it is asked for, so a test can pin which files are opened. */
  function fake(files: Record<string, FileRead>) {
    const read = vi.fn<ReadConfigFile>(async (file) => files[file] ?? { state: "missing" });
    return { read, opened: (): string[] => read.mock.calls.map(([file]) => file).sort() };
  }

  it("opens only the two config files, each with its own size cap", async () => {
    const { read, opened } = fake({});
    await readMcpServers({ home: HOME, env: { CLAUDE_CONFIG_DIR: "/c/claude" }, read });
    expect(opened()).toEqual(["/c/claude/.claude.json", "/fake/home/.codex/config.toml"]);
    expect(read).toHaveBeenCalledWith("/c/claude/.claude.json", CLAUDE_MAX_BYTES);
    expect(read).toHaveBeenCalledWith("/fake/home/.codex/config.toml", CODEX_MAX_BYTES);
    expect([CLAUDE_MAX_BYTES, CODEX_MAX_BYTES]).toEqual([32 * 1024 * 1024, 1024 * 1024]);
  });

  it("returns the servers of each file, parsed by the file's own reader", async () => {
    const { read } = fake({
      "/fake/home/.claude.json": { state: "text", text: JSON.stringify({ mcpServers: { files: { command: "c" } } }) },
      "/fake/home/.codex/config.toml": { state: "text", text: '[mcp_servers.docs]\nurl = "u"\nenabled = false\n' },
    });
    expect(await readMcpServers({ home: HOME, env: {}, read })).toEqual({
      claude: { state: "servers", servers: [{ provider: "claude-code", name: "files", type: "stdio", disabled: false }] },
      codex: { state: "servers", servers: [{ provider: "codex", name: "docs", type: "http", disabled: true }] },
    });
  });

  it("says `no-file` for a missing file and `unreadable` for everything else, one file at a time", async () => {
    const { read } = fake({ "/fake/home/.codex/config.toml": { state: "unreadable" } });
    expect(await readMcpServers({ home: HOME, env: {}, read })).toEqual({ claude: { state: "no-file" }, codex: { state: "unreadable" } });
  });

  it.each([["a file that does not parse", { state: "text", text: "{ not json" } as const], ["a read that throws, with the path in its message", undefined]])("says `unreadable`, with nothing of the failure, for %s", async (_name, outcome) => {
    const read = vi.fn<ReadConfigFile>(async (file) => {
      if (outcome === undefined) throw new Error(`EACCES ${file}`);
      return outcome;
    });
    const result = await readMcpServers({ home: HOME, env: {}, read });
    expect(result).toEqual({ claude: { state: "unreadable" }, codex: { state: "unreadable" } });
    expect(JSON.stringify(result)).not.toContain("/fake/home");
  });
});
