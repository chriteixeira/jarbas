import { describe, expect, it } from "vitest";
import type { McpRow, McpRowType } from "../../../../inventory/mcp/mcp-view.js";
import { TYPE_TEXTS, mcpTexts } from "./mcp-texts.js";

const row = (type: McpRowType, codexOff = false): McpRow => ({
  name: "files", type, agents: [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: codexOff }],
});

describe("mcpTexts", () => {
  it("says what the type is on the bar for every type, in plain words, with the type in brackets", () => {
    const bars = (Object.keys(TYPE_TEXTS) as McpRowType[]).map((type) => [type, mcpTexts(row(type)).short]);
    expect(bars).toEqual([
      ["stdio", "A local program the CLI starts (stdio)."],
      ["http", "A remote server reached over the network (http)."],
      ["sse", "A remote server reached over the network (sse)."],
      ["ws", "A server reached over a WebSocket connection (ws)."],
      ["sdk", "A server of the sdk type. Nothing more is read."],
      ["unknown", "Jarbas could not tell the type (unknown)."],
      ["mixed", "The CLIs give this server different types (mixed)."],
    ]);
  });

  it("adds that the server is switched off, naming the CLI, to the bar and to the popup, and only for a row that has it switched off", () => {
    expect(mcpTexts(row("stdio", true)).short).toBe("A local program the CLI starts (stdio). Switched off in Codex.");
    const off = mcpTexts(row("http", true)).details.join("\n");
    expect(off).toContain("Codex has this server switched off");
    expect(mcpTexts(row("http")).short).not.toContain("Switched off");
    expect(mcpTexts(row("http")).details.join("\n")).not.toContain("switched off:");
  });

  it("builds the popup as the type's paragraph, the paragraph about the switch when there is one, and the closing paragraph, with a blank line between them", () => {
    const plain = mcpTexts(row("sse")).details;
    expect(plain.slice(0, TYPE_TEXTS.sse.details.length)).toEqual(TYPE_TEXTS.sse.details);
    expect(plain[TYPE_TEXTS.sse.details.length]).toBe("");
    expect(mcpTexts(row("sse", true)).details.length).toBeGreaterThan(plain.length);
    expect(mcpTexts(row("sse", true)).details.filter((line) => line === "")).toHaveLength(2);
    expect(plain.filter((line) => line === "")).toHaveLength(1);
  });

  it("says what Jarbas reads and what it never reads, and does not state the files as fixed", () => {
    const closing = mcpTexts(row("stdio")).details.join(" ");
    for (const phrase of ["reads only the server name, its type, and whether Codex has it switched off", "~/.claude.json", "~/.codex/config.toml", "CLAUDE_CONFIG_DIR and CODEX_HOME can move those files", "never reads the value of a command, an argument, a URL, an environment variable, a header, or a secret", "never changes a file"]) {
      expect(closing, phrase).toContain(phrase);
    }
  });
});
