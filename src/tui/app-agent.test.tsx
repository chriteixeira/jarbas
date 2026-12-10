import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, press, pressUntil, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { drawApp, onHome } from "../../test/home-app-fixtures.js";
import type { Provider } from "../catalog/catalog.js";
import type { SetupChoice } from "../config/setup.js";
import type { TuiData } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** The label of each agent's row on Home, and the title of its overview. */
const ROW: Record<Provider, string> = { "claude-code": "Claude", codex: "Codex", opencode: "OpenCode" };
const TITLE: Record<Provider, string> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode" };

/** The overview of `provider` is the screen: its panel is drawn. */
const onAgent = (view: { lines: () => string[] }, provider: Provider): boolean => view.lines().some((line) => line.startsWith(`╭─ ${TITLE[provider]} ─`));
/** The value on the overview line of `label`, or "". */
const value = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.startsWith(`│ ${label} `));
  return line === undefined ? "" : line.slice(2 + label.length).replace(/│$/, "").trim();
};

/** The text of the status line above the hints, without the spinner's frame (it turns with real time). */
const status = (view: { lines: () => string[] }): string => (view.lines().at(-2) ?? "").replace(/^ [^ ] /, "").trim();

/** The app on Home, with `provider`'s row selected by the real Up key and opened with the real Enter, ready for keys. */
async function drawAgent(provider: Provider, props: Parameters<typeof drawApp>[0] = {}) {
  const view = drawApp(props);
  await view.homeLive();
  await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(new RegExp(`^│ ❯ ${ROW[provider]} `)); });
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(onAgent(view, provider)).toBe(true); });
  view.rerender(view.tree); // The overview's key subscription is in place.
  return view;
}

describe("App, an agent's overview", () => {
  it("opens on Enter on an agent row, reads that one CLI's MCP servers and skills, and shows `-` and the status line until they answer", async () => {
    const view = await drawAgent("claude-code");
    await vi.waitFor(() => { expect(view.mcp.probe).toHaveBeenCalledOnce(); });
    expect(view.mcp.probe.mock.calls[0]?.[1]).toBe("claude-code");
    expect(view.skills.probe).toHaveBeenCalledOnce();
    expect(view.skills.probe.mock.calls[0]?.[1]).toBe("claude-code");
    expect(value(view, "MCP servers")).toBe("-");
    expect(value(view, "Skills")).toBe("-");
    view.versions.emit(0, { provider: "claude-code", installed: true, method: "native" });
    view.versions.emit(0, { provider: "claude-code", version: { state: "version", version: "2.1.150" } });
    await vi.waitFor(() => { expect(status(view)).toBe("Reading MCP servers and skills..."); }); // Detection has answered; the reads still run.
    expect(value(view, "Config")).toBe("~/.claude.json");
    view.mcp.emit(0, { state: "read", "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "docs", type: "stdio", disabled: false }] }, codex: { state: "off" } });
    view.skills.emit(0, { state: "read", "claude-code": { state: "read", unreadable: false, skills: [] }, codex: { state: "off" } });
    await vi.waitFor(() => { expect(value(view, "MCP servers")).toBe("1"); });
    expect(value(view, "Skills")).toBe("0");
    await vi.waitFor(() => { expect(status(view)).toBe("Reading the Claude Code account and limits..."); });
    expect(view.lines().at(-1)).toBe(" esc home");
  });

  it("shows how the program was installed and its version from the checks Home runs, as they arrive", async () => {
    const view = await drawAgent("codex");
    expect(value(view, "Installed")).toBe("-");
    expect(status(view)).toBe("Checking the installation...");
    view.versions.emit(0, { provider: "codex", installed: true, method: "homebrew" });
    await vi.waitFor(() => { expect(value(view, "Installed")).toBe("yes, with Homebrew"); });
    expect(value(view, "Version")).toBe("-");
    expect(status(view)).toBe("Checking the installation...");
    view.versions.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    await vi.waitFor(() => { expect(value(view, "Version")).toBe("0.167.2"); });
    expect(status(view)).toBe("Reading MCP servers and skills...");
  });

  it("goes back to Home on Escape with the agent row still selected, and stops the reads it started", async () => {
    const view = await drawAgent("codex");
    await vi.waitFor(() => { expect(view.mcp.probe).toHaveBeenCalledOnce(); });
    const signals = [view.mcp.probe.mock.calls[0]?.[0], view.skills.probe.mock.calls[0]?.[0]];
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.selected()).toMatch(/^│ ❯ Codex /);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true]);
  });

  it("does not quit on q", async () => {
    const view = await drawAgent("opencode");
    await press(view.stdin, "q");
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // The marker: the overview took keys, and q did nothing.
    expect(view.running()).toBe(true);
  });

  it("reads nothing for OpenCode, which has no MCP servers or Skills line", async () => {
    const view = await drawAgent("opencode");
    expect(value(view, "Sessions")).toBe("0");
    expect(view.frame()).not.toMatch(/MCP servers|Skills|Config/);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.mcp.probe).not.toHaveBeenCalled();
    expect(view.skills.probe).not.toHaveBeenCalled();
  });

  it("reads nothing for a CLI that is not checked in Settings, and says so in one line", async () => {
    const setup: SetupChoice = { clis: ["codex"], features: ["sync", "mcp", "skills"] };
    const view = await drawAgent("claude-code", { setup });
    expect(view.frame()).toContain(" Claude Code is not checked in Settings.");
    expect(view.lines().filter((line) => line.startsWith("│ ") && !line.startsWith("│ ❯")).map((line) => line.split(/\s{2,}/)[0])).toEqual(["│ Installed", "│ Sessions"]);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.mcp.probe).not.toHaveBeenCalled();
    expect(view.skills.probe).not.toHaveBeenCalled();
  });

  it("does not read a feature that is off, and says how to turn it on", async () => {
    const view = await drawAgent("claude-code", { setup: { clis: ["claude-code"], features: ["sync", "skills"] } });
    await vi.waitFor(() => { expect(view.skills.probe).toHaveBeenCalledOnce(); });
    expect(value(view, "MCP servers")).toBe("off (turn on Read MCP servers in Settings)");
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.mcp.probe).not.toHaveBeenCalled();
  });

  it("does not open while a sync runs: Enter on an agent row does nothing until it has ended", async () => {
    let finish: (data: TuiData) => void = () => undefined;
    const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finish = resolve; }));
    const view = drawApp({ reload });
    await view.homeLive();
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ OpenCode /); });
    await press(view.stdin, "r", ENTER);
    await vi.waitFor(() => { expect(reload).toHaveBeenCalledOnce(); });
    expect(onAgent(view, "opencode")).toBe(false);
    finish({ entries: [], notices: [] });
    await vi.waitFor(() => { expect(view.lines().at(-1)).toContain("enter open"); });
    await view.homeLive(); // Home takes keys again.
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(onAgent(view, "opencode")).toBe(true); });
  });
});
