import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, KITTY, enterArea, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import type { SetupChoice } from "../config/setup.js";
import { opt as option } from "../../test/setup-screen-fixtures.js";
import { RESTORE_TEXTS } from "./screens/areas/restore/restore-texts.js";
import { areaLine, drawApp, drawSessions, here, listLive, onHome, onMcp, onSetup, onSkills, selectedRow, setupLive } from "../../test/home-app-fixtures.js";
const TWO = (): ReturnType<typeof here>[] => [here("Alpha"), here("Beta")];

afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App Home, a key in the same tick as a screen switch", () => {
  it("does not reach the list, nor Home, after Enter on Home: the selection of both is as it was", async () => {
    const view = drawApp({ entries: TWO() });
    await view.homeLive();
    // One ordered write: Home has not drawn the list yet when the `j` comes. If it reached Home it would select MCP servers there; if it reached the list it would select Beta.
    view.stdin.write(ENTER);
    view.stdin.write("j");
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    expect(selectedRow(view)).toContain("Alpha");
    await listLive(view); // The list takes keys: Beta.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(areaLine(view, "Sessions")).toMatch(/^❯ 1 · Sessions/);
  });

  it("does not reach the list after a digit on Home: an Enter right behind it opens no session", async () => {
    const view = drawApp({ entries: TWO() });
    await view.homeLive();
    view.stdin.write("1");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(onHome(view)).toBe(false); });
    await listLive(view); // The list takes keys: the Enter before it was handled, and did nothing.
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.frame()).not.toContain("Opening...");
  });

  it("does not reach the MCP servers area after a digit on Home: nothing quits, and nothing goes back", async () => {
    const view = drawApp();
    await view.homeLive();
    view.stdin.write("2");
    view.stdin.write("q");
    await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
    await view.mcpLive(); // The area takes keys.
    expect(view.running()).toBe(true);
    expect(view.mcp.probe).toHaveBeenCalledOnce();
  });

  it("does not reach the list, nor Home, after Escape on the list: an Enter and a digit right behind it open no session and no area", async () => {
    const view = await drawSessions({ entries: TWO() });
    await listLive(view);
    // One ordered write (Escape in the kitty form: a lone legacy Escape is held back by Ink for 20 ms, so it would not be a same-tick key). The list has
    // not drawn Home yet when the keys after it come. Enter would open the selected session; `1` would open Sessions again.
    for (const key of [KITTY.escape, ENTER, "1"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive(); // Home takes keys.
    expect(onHome(view)).toBe(true);
    expect(view.open).not.toHaveBeenCalled();
    expect(view.prepare).not.toHaveBeenCalled();
  });

  it("does not reach the MCP servers area, nor Home, after Escape in the area: a `q` right behind it does not quit, and a digit does not open another area", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, "2");
    await vi.waitFor(() => { expect(onMcp(view)).toBe(true); });
    await view.mcpLive();
    for (const key of [KITTY.escape, "q", "3"]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(view.running()).toBe(true);
    expect(view.skills.probe).not.toHaveBeenCalled();
  });

  it("does not reach the Skills area after a digit on Home: a `q` right behind it does not quit", async () => {
    const view = drawApp();
    await view.homeLive();
    view.stdin.write("3");
    view.stdin.write("q");
    await vi.waitFor(() => { expect(onSkills(view)).toBe(true); });
    await view.skillsLive(); // The area takes keys.
    expect(view.running()).toBe(true);
    expect(view.skills.probe).toHaveBeenCalledOnce();
  });

  it("does not reach the Skills area, nor Home, after Escape in the area: a `q` right behind it does not quit, and a digit does not open another area", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, "3");
    await vi.waitFor(() => { expect(onSkills(view)).toBe(true); });
    await view.skillsLive();
    for (const key of [KITTY.escape, "q", "2"]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(view.running()).toBe(true);
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });

  it("does not reach the Restore page after a digit on Home: letters and an Enter right behind it type nothing into its field", async () => {
    const view = drawApp();
    await view.homeLive();
    for (const key of ["5", "x", "q", ENTER]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.askFile); });
    view.rerender(view.tree);
    await pressUntil(view.stdin, "a", () => { expect(view.lines()[2]).toMatch(/^│ a+_ +│$/); }); // The field takes keys.
    expect(view.lines()[2]).not.toContain("x");
    expect(view.frame()).not.toContain(RESTORE_TEXTS.noFile); // The Enter never reached the field.
    expect(view.running()).toBe(true);
  });

  it("does not reach Home after Escape on the Restore page: a digit right behind it opens no area", async () => {
    const view = drawApp();
    await view.homeLive();
    await press(view.stdin, "5");
    await vi.waitFor(() => { expect(view.frame()).toContain(RESTORE_TEXTS.askFile); });
    view.rerender(view.tree);
    for (const key of [KITTY.escape, "2"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(onHome(view)).toBe(true);
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });
});

describe("App Home, a key in the same tick as a switch to or from an agent's overview", () => {
  const onCodex = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.startsWith("╭─ Codex ─"));

  it("does not reach Home, nor the overview, after Enter on an agent row: the selection on Home is as it was", async () => {
    const view = drawApp();
    await view.homeLive();
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ OpenCode /); });
    await press(view.stdin, "k");
    await vi.waitFor(() => { expect(view.selected()).toMatch(/^│ ❯ Codex /); });
    // One ordered write: if the `k` reached Home it would select Claude there; `2` would open the MCP servers area.
    for (const key of [ENTER, "k", "2"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onCodex(view)).toBe(true); });
    view.rerender(view.tree);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // The overview takes keys.
    expect(view.selected()).toMatch(/^│ ❯ Codex /);
    expect(view.mcp.probe).toHaveBeenCalledOnce(); // Only the overview's own read, of Codex.
    expect(view.mcp.probe.mock.calls[0]?.[1]).toBe("codex");
  });

  it("does not reach Home after Escape on the overview: a `q` and a digit right behind it neither quit nor open an area", async () => {
    const view = drawApp();
    await view.homeLive();
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ OpenCode /); });
    await press(view.stdin, "k", ENTER);
    await vi.waitFor(() => { expect(onCodex(view)).toBe(true); });
    view.rerender(view.tree);
    for (const key of [KITTY.escape, "q", "3"]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(view.running()).toBe(true);
    expect(view.skills.probe).toHaveBeenCalledOnce(); // The overview's own read; `3` opened no Skills area.
    expect(onSkills(view)).toBe(false);
  });
});

describe("App Home, a key in the same tick as a switch to or from a turn-on prompt", () => {
  const CLIS: SetupChoice["clis"] = ["claude-code", "codex"];

  it("does not reach the prompt of an area whose feature is off after a digit on Home: an Enter right behind it saves nothing", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ setup: { clis: CLIS, features: ["sync", "skills"] }, saveSetup });
    await view.homeLive();
    view.stdin.write("2");
    view.stdin.write(ENTER);
    await vi.waitFor(() => { expect(view.lines().some((line) => line.includes("Reading MCP servers is off"))).toBe(true); });
    view.rerender(view.tree); // The prompt takes keys.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // The marker: the prompt took keys, and the Enter before it did nothing.
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.mcp.probe).toHaveBeenCalledOnce();
  });

  it("does not reach the prompt, nor Home, after Escape on the prompt: an Enter and a digit right behind it save nothing and open no area", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ setup: { clis: CLIS, features: ["mcp", "skills"] }, saveSetup });
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(view.lines().some((line) => line.includes("Reading sessions is off"))).toBe(true); });
    for (const key of [KITTY.escape, ENTER, "2"]) view.stdin.write(key); // The kitty form: a lone legacy Escape is held back by Ink for 20 ms.
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(saveSetup).not.toHaveBeenCalled();
    expect(view.reload).not.toHaveBeenCalled();
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });

  it("does not reach the Setup screen after Enter on the no-CLI prompt: a space right behind it toggles no box and saves nothing", async () => {
    const saveSetup = vi.fn(async () => undefined);
    const view = drawApp({ setup: { clis: [], features: ["sync", "mcp", "skills"] }, saveSetup });
    await view.homeLive();
    await enterArea(view, view.tree, "2");
    await vi.waitFor(() => { expect(view.lines().some((line) => line.includes("No CLI is checked"))).toBe(true); });
    view.stdin.write(ENTER);
    view.stdin.write(" "); // The Setup screen has not been drawn yet: if it reached it, it would check the first CLI.
    await vi.waitFor(() => { expect(onSetup(view)).toBe(true); });
    await setupLive(view); // The Setup screen takes keys, so the space before it was handled, and did nothing.
    expect(option(view, "Claude Code")).toContain("[ ]");
    expect(saveSetup).not.toHaveBeenCalled();
  });
});
