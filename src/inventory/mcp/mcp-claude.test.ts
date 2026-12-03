import { describe, expect, it } from "vitest";
import { claudeServers } from "./mcp-claude.js";

const MARKER = "MARKER-CLAUDE-SECRET";

describe("claudeServers", () => {
  it("takes only the top-level mcpServers: projects, account data, prompt text, and every other key give nothing", () => {
    const document = {
      oauthAccount: { emailAddress: MARKER, organizationUuid: MARKER }, userID: MARKER, anonymousId: MARKER, machineID: MARKER,
      claudeAiMcpEverConnected: [MARKER],
      projects: { "/work/app": { mcpServers: { [`local-${MARKER}`]: { type: "http", url: MARKER } }, lastSessionFirstPrompt: MARKER, disabledMcpServers: [MARKER] } },
      mcpServers: {
        files: { type: "stdio", command: MARKER, args: [MARKER], env: { TOKEN: MARKER } },
        docs: { type: "http", url: `https://example.test/?key=${MARKER}`, headers: { Authorization: MARKER }, oauth: { clientId: MARKER } },
        bare: { command: "c" },
      },
    };
    const servers = claudeServers(JSON.stringify(document));
    expect(servers).toEqual([
      { provider: "claude-code", name: "bare", type: "stdio", disabled: false },
      { provider: "claude-code", name: "docs", type: "http", disabled: false },
      { provider: "claude-code", name: "files", type: "stdio", disabled: false },
    ]);
    expect(JSON.stringify(servers)).not.toContain(MARKER);
  });

  it("never reads `enabled`: a Claude Code entry is never disabled", () => {
    expect(claudeServers(JSON.stringify({ mcpServers: { a: { command: "c", enabled: false } } }))).toEqual([{ provider: "claude-code", name: "a", type: "stdio", disabled: false }]);
  });

  it.each([["no mcpServers key", { other: 1 }], ["mcpServers that is a list", { mcpServers: [{ command: "c" }] }], ["mcpServers that is text", { mcpServers: MARKER }], ["null", { mcpServers: null }]])("is readable and empty for %s", (_name, document) => {
    expect(claudeServers(JSON.stringify(document))).toEqual([]);
  });

  it.each([["not JSON", `{ "mcpServers": ${MARKER}`], ["a JSON list", "[]"], ["JSON text", JSON.stringify(MARKER)], ["JSON null", "null"], ["an empty file", ""]])("is undefined (unreadable) for %s, with nothing of the text kept", (_name, text) => {
    expect(claudeServers(text)).toBeUndefined();
  });
});
