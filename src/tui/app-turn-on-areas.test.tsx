import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { McpResult } from "../inventory/mcp/mcp-read.js";
import type { SkillsResult } from "../inventory/skills/skills-read.js";
import { ENTER, ESCAPE, cleanupUntilExit, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, onHome } from "../../test/home-app-fixtures.js";
import { PAGES, openPrompt, pendingSave } from "../../test/turn-on-fixtures.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe.each(PAGES.filter((page) => page.feature !== "sync"))("App, turning on $name", (page) => {
  const read = (view: ReturnType<typeof drawApp>) => (page.feature === "mcp" ? view.mcp : view.skills);
  const result = (): McpResult | SkillsResult => page.feature === "mcp"
    ? { state: "read", "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "files", type: "stdio", disabled: false }] }, codex: { state: "no-file" } }
    : { state: "read", "claude-code": { state: "read", skills: [{ provider: "claude-code", name: "review", source: "own" }], unreadable: false }, codex: { state: "read", skills: [], unreadable: false } };

  it("saves the exact choice once, stays on the page, reads only that area again, and shows what it read: no sync, no version check, no jump to Home", async () => {
    const save = pendingSave();
    const view = await openPrompt(page, { saveSetup: save.saveSetup });
    await vi.waitFor(() => { expect(read(view).runs).toHaveLength(1); }); // The read of the opening, which found the feature off.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(save.saveSetup).toHaveBeenCalledExactlyOnceWith(page.turnedOn); });
    expect(read(view).runs).toHaveLength(1); // Not before the write has finished.
    save.done();
    await vi.waitFor(() => { expect(read(view).runs).toHaveLength(2); });
    expect(read(view).probe.mock.calls[0]?.[0].aborted).toBe(true); // The older read is dropped.
    await vi.waitFor(() => { expect(view.lines()[2]).toBe(" checking"); });
    expect(page.isShown(view)).toBe(true);
    read(view).emit(1, result() as never);
    await vi.waitFor(() => { expect(view.frame()).toMatch(page.feature === "mcp" ? /❯ files\s+stdio\s+Claude\s/ : /❯ review\s+Claude\s+own/); });
    expect(view.frame()).not.toContain(page.heading);
    expect(view.lines().at(-1)).toBe(" ↑↓ jk move · ? details · esc home");
    expect(view.versions.probe).toHaveBeenCalledOnce();
    expect(view.reload).not.toHaveBeenCalled();
    expect(onHome(view)).toBe(false);
    expect((page.feature === "mcp" ? view.skills : view.mcp).probe).not.toHaveBeenCalled(); // The other area never read.
  });

  it("keeps the page from then on: Escape goes Home, and opening it again reads again with no prompt", async () => {
    const view = await openPrompt(page);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(read(view).runs).toHaveLength(2); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await press(view.stdin, page.key);
    await vi.waitFor(() => { expect(read(view).runs).toHaveLength(3); });
    expect(view.frame()).not.toContain(page.heading);
    expect(view.saveSetup).toHaveBeenCalledOnce();
  });
});
