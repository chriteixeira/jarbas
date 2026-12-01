import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { cleanupUntilExit, press } from "../../test/tui-fixtures.js";
import { draw } from "../../test/inventory-app-fixtures.js";
import { readMcpServers } from "../inventory/mcp-read.js";
import { createInventoryProbe } from "../inventory/probe.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App inventory screen, the MCP servers block", () => {
  it("shows the MCP block as `checking` until its result arrives, then the servers", async () => {
    const view = draw({ height: 14 });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/MCP servers[\s\S]*checking/); });
    view.inventory.emit(0, { mcp: { state: "read", claude: { state: "servers", servers: [{ provider: "claude-code", name: "files", type: "stdio", disabled: false }] }, codex: { state: "no-file" } } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/files\s+stdio\s+Claude\s/); });
    expect(view.frame()).toContain("Codex: no config file");
    expect(view.lines().slice(6).join("\n")).not.toContain("checking");
  });

  it("puts nothing but the name, the type, and the disabled flag on screen, whatever the config files hold: no frame ever carries a marker", async () => {
    const MARKER = "MARKER-ON-SCREEN-SECRET";
    const files: Record<string, string> = {
      "/fake/home/.claude.json": JSON.stringify({
        oauthAccount: { emailAddress: MARKER }, projects: { "/work": { lastSessionFirstPrompt: MARKER, mcpServers: { [`local-${MARKER}`]: { url: MARKER } } } },
        mcpServers: { files: { command: MARKER, args: [MARKER], env: { K: MARKER } }, docs: { type: "http", url: MARKER, headers: { Authorization: MARKER }, oauth: { clientSecret: MARKER } } },
      }),
      "/fake/home/.codex/config.toml": `model = "${MARKER}"\n[mcp_servers.search]\ncommand = "${MARKER}"\nenabled = false\nenv = { K = "${MARKER}" }\n`,
    };
    const probe = createInventoryProbe({
      listers: [], detectTimeoutMs: 50, granted: async () => new Set(), checkVersion: async () => undefined, mcpAllowed: async () => true,
      readMcp: () => readMcpServers({ home: "/fake/home", env: {}, read: async (file) => (files[file] === undefined ? { state: "missing" } : { state: "text", text: files[file] }) }),
    });
    const view = draw({ inventory: probe, height: 16 });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.frame()).toMatch(/search\s+stdio\s+Codex \(disabled\)/); });
    expect(view.frame()).toMatch(/docs\s+http\s+Claude\s/);
    expect(view.frame()).toMatch(/files\s+stdio\s+Claude\s/);
    expect(view.frames.filter((frame) => frame.includes(MARKER))).toEqual([]);
  });

  it("shows the fixed not-checked line when the probe reports no inventory consent", async () => {
    const view = draw({ height: 14 });
    await press(view.stdin, "i");
    await vi.waitFor(() => { expect(view.inventory.runs).toHaveLength(1); });
    view.inventory.emit(0, { mcp: { state: "not-checked" } });
    await vi.waitFor(() => { expect(view.frame()).toContain("MCP servers: not checked. Allow with: mirante config inventory-consent grant"); });
  });
});
