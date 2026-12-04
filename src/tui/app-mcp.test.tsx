import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { CTRL_C, ENTER, ESCAPE, enterArea, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, here, onHome, onMcp, selectedRow, listLive } from "../../test/home-app-fixtures.js";
import type { Provider } from "../catalog/catalog.js";
import { MCP_UNREADABLE, readMcpServers } from "../inventory/mcp/mcp-read.js";
import type { McpRead, McpResult } from "../inventory/mcp/mcp-read.js";
import { createAreaRead, createVersionProbe } from "../inventory/probe.js";
import type { AreaRead } from "../inventory/probe.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const BOTH: ReadonlySet<Provider> = new Set<Provider>(["claude-code", "codex"]);

/** The real MCP read over a fake file read, built as the app builds it. */
const mcpRead = (allowed: () => Promise<ReadonlySet<Provider>>, read: (allowed: ReadonlySet<Provider>) => Promise<McpRead>): AreaRead<McpResult> =>
  createAreaRead<McpRead>({ allowed, read, failed: () => MCP_UNREADABLE });

/** The app on Home, then the real `2` key into the MCP servers area, ready for keys. */
async function drawMcp(props: Parameters<typeof drawApp>[0] = {}) {
  const view = drawApp(props);
  await view.homeLive();
  await press(view.stdin, "2");
  await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
  await vi.waitFor(() => { expect(view.mcp.runs).toHaveLength(1); });
  await view.mcpLive();
  return view;
}

describe("App MCP servers area", () => {
  it("shows the block as `checking` until its result arrives, then the servers, each with the agents that have it", async () => {
    const view = drawApp();
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(view.mcp.runs).toHaveLength(1); });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/MCP servers\n\n checking/); });
    view.mcp.emit(0, { state: "read", "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "files", type: "stdio", disabled: false }] }, codex: { state: "no-file" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/files\s+stdio\s+Claude\s/); });
    expect(view.frame()).toContain("Codex: no config file");
    expect(view.frame()).not.toContain("checking");
    expect(view.frame()).toMatch(/❯ files\s+stdio\s+Claude\s/); // The first server is selected.
    expect(view.lines().at(-2)).toBe(" A local program the CLI starts (stdio).");
    expect(view.lines().at(-1)).toBe(" ↑↓ jk move · ? details · esc home");
  });

  it("shows the fixed not-checked line when the probe reports that no CLI is allowed", async () => {
    const view = await drawMcp();
    expect(view.frame()).toContain("MCP servers: not checked. Check a CLI and Read MCP servers in Settings.");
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
    const mcp = mcpRead(async () => BOTH, (allowed) => readMcpServers({ home: "/fake/home", env: {}, allowed, read: async (file) => (files[file] === undefined ? { state: "missing" } : { state: "text", text: files[file] }) }));
    const view = drawApp({ mcp, height: 16 });
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(view.frame()).toMatch(/search\s+stdio\s+Codex \(disabled\)/); });
    expect(view.frame()).toMatch(/docs\s+http\s+Claude\s/);
    expect(view.frame()).toMatch(/files\s+stdio\s+Claude\s/);
    expect(view.frames.filter((frame) => frame.includes(MARKER))).toEqual([]);
  });

  describe("when the config files are read", () => {
    /** The real probes (both) over a fake read: what was asked, and the setup. */
    function realProbes(allowed: () => Promise<ReadonlySet<Provider>>) {
      const readMcp = vi.fn(async (): Promise<McpRead> => ({ "claude-code": { state: "no-file" }, codex: { state: "no-file" } }));
      const mcpAllowed = vi.fn(allowed);
      const mcp = mcpRead(mcpAllowed, readMcp);
      const versions = createVersionProbe({
        listers: [], detectTimeoutMs: 50, allowed: async () => new Set(), checkVersion: async () => undefined,
      });
      return { readMcp, mcpAllowed, mcp, versions };
    }

    it("never on Home, even with every CLI and Read MCP servers checked: the version checks run, no setup is read for the MCP block and no file is opened", async () => {
      const real = realProbes(async () => BOTH);
      const reload = vi.fn(async () => ({ entries: [], notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } as const }));
      const view = drawApp({ versions: real.versions, mcp: real.mcp, reload });
      // The version checks have finished: with no lister every provider is `not found`, and the whole table says so.
      await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not found/); });
      await press(view.stdin, "r"); // And again on `r`: still no file.
      await vi.waitFor(() => { expect(view.frame()).toContain("Sync: finished"); });
      expect(real.mcpAllowed).not.toHaveBeenCalled();
      expect(real.readMcp).not.toHaveBeenCalled();
    });

    it("only when the area opens, once per opening, and only for the allowed CLIs: the setup is read first, then the files", async () => {
      const real = realProbes(async () => BOTH);
      const view = drawApp({ versions: real.versions, mcp: real.mcp });
      await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not found/); });
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(real.readMcp).toHaveBeenCalledExactlyOnceWith(BOTH, expect.any(AbortSignal)); });
      expect(real.mcpAllowed).toHaveBeenCalledOnce();
      await vi.waitFor(() => { expect(view.frame()).toContain("Codex: no config file"); }); // Both files said `no config file`: the block says so for each.
    });

    it("never when no CLI is allowed: nothing is read, and the block says where to allow it", async () => {
      const real = realProbes(async () => new Set<Provider>());
      const view = drawApp({ versions: real.versions, mcp: real.mcp });
      await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not found/); });
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(view.frame()).toContain("MCP servers: not checked. Check a CLI and Read MCP servers in Settings."); });
      expect(real.mcpAllowed).toHaveBeenCalledOnce();
      expect(real.readMcp).not.toHaveBeenCalled();
    });

    it("reads the setup again every time the area opens", async () => {
      const real = realProbes(async () => BOTH);
      const view = drawApp({ versions: real.versions, mcp: real.mcp });
      await vi.waitFor(() => { expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not found/); });
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(real.mcpAllowed).toHaveBeenCalledOnce(); });
      await vi.waitFor(() => { expect(view.frame()).toContain("Codex: no config file"); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(real.mcpAllowed).toHaveBeenCalledTimes(2); });
      expect(real.readMcp).toHaveBeenCalledTimes(2);
    });
  });

  it("settles the block as unreadable when the read itself throws, with nothing of the failure on screen (the runner's net)", async () => {
    const mcp: AreaRead<McpResult> = async () => { throw new Error("boom /Users/someone"); };
    const view = drawApp({ mcp });
    await view.homeLive();
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(view.frame()).toContain("Claude: unreadable"); });
    expect(view.frame()).toContain("Codex: unreadable");
    expect(view.frame()).not.toContain("checking");
    expect(view.frames.filter((frame) => frame.includes("boom"))).toEqual([]);
  });

  describe("closing it", () => {
    it("goes back to Home on Escape, aborts the read that is still running, and drops a result that arrives after", async () => {
      const signals: AbortSignal[] = [];
      const runs: ((result: McpResult) => void)[] = [];
      const mcp: AreaRead<McpResult> = vi.fn((signal) => new Promise<McpResult>((resolve) => { runs.push(resolve); signals.push(signal); }));
      const view = drawApp({ mcp });
      await view.homeLive();
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(runs).toHaveLength(1); });
      await vi.waitFor(() => { expect(view.frame()).toContain("checking"); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      expect(signals[0]?.aborted).toBe(true);
      runs[0]?.({ state: "read", "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "late-server", type: "stdio", disabled: false }] }, codex: { state: "no-file" } });
      // Home taking keys again is the marker that the app handled what came after the late result.
      await view.homeLive();
      expect(view.frame()).not.toContain("late-server");
    });

    it("starts from `checking` every time it opens, and never shows the result of an earlier opening", async () => {
      const view = drawApp();
      await view.homeLive();
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(view.mcp.runs).toHaveLength(1); });
      view.mcp.emit(0, { state: "read", "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "first-open", type: "stdio", disabled: false }] }, codex: { state: "no-file" } });
      await vi.waitFor(() => { expect(view.frame()).toContain("first-open"); });
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      await view.homeLive();
      await press(view.stdin, "2");
      await vi.waitFor(() => { expect(view.mcp.runs).toHaveLength(2); });
      expect(view.frame()).not.toContain("first-open");
      expect(view.frame()).toContain("checking");
    });

    it("quits on Ctrl+C", async () => {
      const view = await drawMcp();
      await press(view.stdin, CTRL_C);
      await vi.waitFor(() => { expect(view.running()).toBe(false); });
    });

    it("does nothing on q: Jarbas quits only on Home, so the area stays as it was and Escape still goes back", async () => {
      const view = await drawMcp();
      const before = view.frame();
      await press(view.stdin, "q");
      expect(view.frame()).toBe(before);
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // Taking the Escape is the positive marker that the `q` did not quit.
      expect(view.running()).toBe(true);
    });
  });

  it("does not let the list's keys reach the list while the area is open: Enter, r, o, s, a, /, and j do nothing", async () => {
    const view = drawApp({ entries: [here("Alpha"), here("Beta")] });
    await view.homeLive();
    await press(view.stdin, "1");
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    await listLive(view); // The list is on Beta.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
    await view.mcpLive();
    await press(view.stdin, ENTER, "r", "o", "s", "a", "/", "j");
    expect(onMcp(view)).toBe(true);
    // Escape and `1` are the marker that every key before them was handled, and the list is as it was: Beta selected, no search, nothing busy.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await pressUntil(view.stdin, "1", () => { expect(onHome(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Beta");
    expect(view.lines()[0]).not.toContain("search");
    expect(view.lines()[0]).not.toContain("archived shown");
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Open in");
  });

  it("holds at 80 columns and at small heights: every line fits and the height is used exactly", async () => {
    for (const height of [1, 2, 4, 6, 7, 12]) { // The boundaries; `area-layout.test.ts` covers the rest.
      const view = drawApp({ height });
      await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
      await enterArea(view, view.tree, "2");
      await vi.waitFor(() => { expect(view.mcp.probe).toHaveBeenCalledOnce(); });
      await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("esc home"); });
      expect(view.lines()).toHaveLength(height);
      for (const line of view.lines()) expect([...line].length).toBeLessThanOrEqual(80);
      cleanup();
    }
  });
});
