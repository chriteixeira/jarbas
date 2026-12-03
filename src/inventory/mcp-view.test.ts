import { describe, expect, it } from "vitest";
import type { McpServer } from "./mcp-entries.js";
import type { McpFileResult } from "./mcp-read.js";
import { MCP_TEXTS, mcpView, mergeServers } from "./mcp-view.js";

const server = (provider: McpServer["provider"], name: string, overrides: Partial<McpServer> = {}): McpServer => ({ provider, name, type: "stdio", disabled: false, ...overrides });
const servers = (list: McpServer[]): McpFileResult => ({ state: "servers", servers: list });
const read = (claude: McpFileResult, codex: McpFileResult) => mcpView({ state: "read", "claude-code": claude, codex });

describe("mergeServers", () => {
  it("makes one line of a server with the same name in both CLIs, agents in provider order whatever the input order", () => {
    const lines = mergeServers([server("codex", "docs", { type: "http" }), server("claude-code", "docs", { type: "http" })]);
    expect(lines).toEqual([{ kind: "server", name: "docs", type: "http", agents: [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: false }] }]);
  });

  it("keeps a server that only one CLI has as its own line with that one agent", () => {
    const lines = mergeServers([server("codex", "b"), server("claude-code", "a")]);
    expect(lines.map((line) => [line.name, line.agents.map((agent) => agent.provider)])).toEqual([["a", ["claude-code"]], ["b", ["codex"]]]);
  });

  it("shows the type the CLIs agree on, and `mixed` when they differ (also with `unknown`)", () => {
    expect(mergeServers([server("claude-code", "x", { type: "sse" }), server("codex", "x", { type: "sse" })])[0]?.type).toBe("sse");
    expect(mergeServers([server("claude-code", "x", { type: "stdio" }), server("codex", "x", { type: "http" })])[0]?.type).toBe("mixed");
    expect(mergeServers([server("claude-code", "x", { type: "stdio" }), server("codex", "x", { type: "unknown" })])[0]?.type).toBe("mixed");
  });

  it("carries the disabled flag of each agent: a Codex server switched off stays enabled for Claude Code", () => {
    const [line] = mergeServers([server("claude-code", "x"), server("codex", "x", { disabled: true })]);
    expect(line?.agents).toEqual([{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: true }]);
  });

  it("matches by the exact name only: a different spelling is another server", () => {
    expect(mergeServers([server("claude-code", "Docs"), server("codex", "docs"), server("codex", "docs ")]).map((line) => line.name)).toEqual(["Docs", "docs", "docs "]);
  });

  it("sorts by name in code unit order, not by locale", () => {
    expect(mergeServers([server("codex", "b"), server("codex", "a"), server("codex", "B"), server("codex", "é")]).map((line) => line.name)).toEqual(["B", "a", "b", "é"]);
  });

  it("is built from the allowed facts only: a field that does not belong never reaches a line", () => {
    const given = { provider: "codex", name: "x", type: "http", disabled: false, command: "MARKER", env: { A: "MARKER" }, url: "MARKER" } as McpServer;
    expect(JSON.stringify(mergeServers([given]))).not.toContain("MARKER");
  });
});

describe("mcpView", () => {
  it("is `checking` until the probe has answered, and the fixed not-checked line when no CLI is allowed", () => {
    expect(mcpView(undefined)).toEqual({ table: false, lines: [{ kind: "note", text: "checking" }] });
    expect(mcpView({ state: "not-checked" })).toEqual({ table: false, lines: [{ kind: "note", text: "MCP servers: not checked. Check a CLI and Read MCP servers in Settings." }] });
  });

  it("is a table of the merged servers when there are servers", () => {
    const view = read(servers([server("claude-code", "a")]), servers([server("codex", "a"), server("codex", "b")]));
    expect(view.table).toBe(true);
    expect(view.lines.map((line) => line.kind === "server" && [line.name, line.agents.length])).toEqual([["a", 2], ["b", 1]]);
  });

  it("puts one fixed line per missing or unusable file below the servers, Claude Code first", () => {
    expect(read({ state: "no-file" }, servers([server("codex", "a")])).lines).toEqual([
      expect.objectContaining({ kind: "server", name: "a" }),
      { kind: "state", provider: "claude-code", text: "no config file" },
    ]);
    expect(read({ state: "off" }, servers([server("codex", "a")])).lines).toEqual([
      expect.objectContaining({ kind: "server", name: "a" }),
      { kind: "state", provider: "claude-code", text: "CLI not checked in Settings" },
    ]);
    expect(read({ state: "unreadable" }, { state: "no-file" }).lines).toEqual([
      { kind: "state", provider: "claude-code", text: "unreadable" },
      { kind: "state", provider: "codex", text: "no config file" },
    ]);
  });

  it("says `No MCP servers found.` only when both files were read and have none; one unusable file shows just its own line", () => {
    expect(read(servers([]), servers([]))).toEqual({ table: false, lines: [{ kind: "note", text: MCP_TEXTS.none }] });
    expect(read(servers([]), { state: "unreadable" })).toEqual({ table: false, lines: [{ kind: "state", provider: "codex", text: "unreadable" }] });
  });
});
