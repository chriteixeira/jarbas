import { TUI_HINT } from "../cli/tui.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, CTRL_C, ENTER, ESCAPE, KITTY, enterArea, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { areaLine, drawApp, drawSessions, here, listLive, onHome, onMcp, selectedRow } from "../../test/home-app-fixtures.js";
import { JARBAS_VERSION } from "../version.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];

describe("App on Home", () => {
  it("starts on Home, not on the session list: the wordmark with the version, the CLI table, the sync line, the numbered areas, and the hints", () => {
    const view = drawApp({ entries: [here("A", { provider: "claude-code" }), here("B", { provider: "codex", archived: true }), here("C", { provider: "codex", missing: true })] });
    expect(view.lines()).toHaveLength(24);
    expect(view.lines()[1]).toBe(` █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  ${JARBAS_VERSION}`);
    expect(view.lines().find((line) => line.includes("Claude"))).toMatch(/Claude\s+checking\s+1 /);
    expect(view.lines().find((line) => line.includes("Codex"))).toMatch(/Codex\s+checking\s+1 /); // Archived counts, missing does not.
    expect(areaLine(view, "Sessions")).toMatch(/^❯ 1 · Sessions\s+2 sessions$/);
    expect(areaLine(view, "MCP servers")).toBe("  2 · MCP servers");
    expect(view.lines().at(-1)).toBe(" enter open · r sync · ? details · ↑↓ jk move · q quit");
    expect(areaLine(view, "Skills")).toBe("  3 · Skills");
    expect(areaLine(view, "Settings")).toBe("  4 · Settings");
    expect(view.frame()).not.toContain("Sessions ·"); // The list's title.
    expect(view.frame()).not.toContain("Details");
  });

  it("starts the version checks once, at the first paint, and never the MCP read", async () => {
    const view = drawApp();
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });

  it("fills each version in as its check ends, and keeps them while the user is in an area and when they come back", async () => {
    const view = drawApp({ entries: TWO() });
    await vi.waitFor(() => { expect(view.versions.runs).toHaveLength(1); });
    view.versions.emit(0, { provider: "codex", installed: true });
    view.versions.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    view.versions.emit(0, { provider: "opencode", installed: false });
    view.versions.emit(0, { provider: "opencode", version: { state: "none" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Codex\s+yes\s+0\.167\.2/); });
    expect(view.frame()).toMatch(/OpenCode\s+experimental\s+not found\s+0/);
    expect(view.frame()).toMatch(/Claude\s+checking/);
    await enterArea(view, view.tree);
    // A result that arrives while an area is open is kept for Home.
    view.versions.emit(0, { provider: "claude-code", installed: true });
    view.versions.emit(0, { provider: "claude-code", version: { state: "version", version: "2.1.150" } });
    await listLive(view);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.frame()).toMatch(/Claude\s+yes\s+2\.1\.150/);
    expect(view.frame()).toMatch(/Codex\s+yes\s+0\.167\.2/);
    expect(view.versions.probe).toHaveBeenCalledOnce(); // Going to an area and back runs nothing again.
  });

  it("shows `not checked` for a provider the probe did not check", async () => {
    const view = drawApp();
    await vi.waitFor(() => { expect(view.versions.runs).toHaveLength(1); });
    view.versions.emit(0, { provider: "claude-code", installed: true });
    view.versions.emit(0, { provider: "claude-code", version: { state: "not-checked" } });
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Claude\s+yes\s+not checked/); });
  });

  it.each([
    ["the sync that ran, with its time and no notices", { notices: [], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } as const }, "Sync: finished at 10:05"],
    ["the notices it returned, as a count", { notices: ["a", "b"], sync: { kind: "finished", at: "2026-12-01T10:05:00.000Z" } as const }, "Sync: finished at 10:05 (2 notices)"],
    ["manual mode", { notices: [], sync: { kind: "manual" } as const }, "Sync: manual (press r)"],
    ["a sync that could not run, with its fixed text", { notices: ["Sync skipped: the catalog or config is locked. Run jarbas sync to see why."], sync: { kind: "skipped" } as const }, "Sync skipped: the catalog or config is locked. Run jarbas sync to see why."],
  ])("draws the sync line for %s", (_name, props, text) => {
    expect(drawApp(props).lines()).toContain(` ${text}`);
  });

  it("keeps the notices off Home's sync line text, and on the status line of the list", async () => {
    const view = await drawSessions({ notices: [TUI_HINT], sync: { kind: "skipped" }, entries: TWO() });
    expect(view.lines().at(-2)).toBe(TUI_HINT);
  });

  describe("opening an area", () => {
    it.each([["Enter", ENTER], ["Enter in the kitty form", KITTY.enter], ["the digit 1", "1"]])("opens Sessions on %s, with the list as it always was", async (_name, key) => {
      const view = drawApp({ entries: TWO() });
      await pressUntil(view.stdin, key, () => { expect(onHome(view)).toBe(false); });
      expect(view.lines()[0]).toMatch(/^╭─ Sessions · ~\/project\/jarbas ─+ 1\/2 ─╮$/);
      expect(selectedRow(view)).toContain("Alpha");
      expect(view.open).not.toHaveBeenCalled();
    });

    it.each([["Enter on the second area", [ARROW_DOWN, ENTER]], ["the digit 2", ["2"]]])("opens the MCP servers area on %s, and starts its read then and not before", async (_name, keys) => {
      const view = drawApp();
      await view.homeLive();
      expect(view.mcp.probe).not.toHaveBeenCalled();
      await press(view.stdin, ...keys);
      await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
      expect(view.mcp.probe).toHaveBeenCalledOnce();
      expect(view.frame()).not.toContain("1 · Sessions");
    });

    it("ignores a digit with no area and a paste of digits", async () => {
      const view = drawApp();
      await view.homeLive();
      await press(view.stdin, "5", "0", "12", "q"); // 4 is Settings now, so the digits with no area start at 5.
      await vi.waitFor(() => { expect(view.running()).toBe(false); }); // `q` is the marker: it quit on Home, so no screen had taken it, and nothing opened before it.
      expect(view.mcp.probe).not.toHaveBeenCalled();
    });

    it("quits on q and on Ctrl+C", async () => {
      for (const quit of ["q", CTRL_C]) {
        const view = drawApp();
        expect(view.running()).toBe(true);
        await view.homeLive();
        await press(view.stdin, quit);
        await vi.waitFor(() => { expect(view.running()).toBe(false); });
        cleanup();
      }
    });
  });

  it("holds at 80 columns and at small heights: every line fits and the height is used exactly", async () => {
    for (const height of [1, 2, 4, 6, 8, 12, 24]) { // The boundaries; `home-layout.test.ts` covers the rest.
      const view = drawApp({ height, entries: [here("Alpha")] });
      await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); });
      expect(view.lines()).toHaveLength(height);
      for (const line of view.lines()) expect([...line].length).toBeLessThanOrEqual(80);
      cleanup();
    }
  });
});
