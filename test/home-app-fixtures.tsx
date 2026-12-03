import { vi, expect } from "vitest";
import { render } from "ink-testing-library";
import type { CatalogEntry } from "../src/catalog/catalog.js";
import type { OpenSession, PrepareOpen } from "../src/launch/open.js";
import type { McpResult } from "../src/inventory/mcp-read.js";
import type { AreaRead, VersionProbe, VersionUpdate } from "../src/inventory/probe.js";
import type { SkillsResult } from "../src/inventory/skills-read.js";
import { App } from "../src/tui/app.js";
import type { TuiData, TuiProps } from "../src/tui/app.js";
import { SAVED_SETUP, enterArea, entry, pressUntil } from "./tui-fixtures.js";

export const FOLDER = "/home/me/project/mirante";

/** A probe that does nothing by itself: the test calls `emit` for the run it wants, as the real checks would. */
function fakeProbe() {
  const runs: ((update: VersionUpdate) => void)[] = [];
  const probe = vi.fn<VersionProbe>(async (onUpdate) => { runs.push(onUpdate); });
  return { probe, runs, emit: (run: number, update: VersionUpdate): void => { runs[run]?.(update); } };
}

/**
 * An area's read the test drives: `emit` answers the run it names, once (a run has one result). A run that is aborted settles with a
 * result nobody uses, as the real read does, so the next run is not held behind it. A run answers once, so `mcpLive` and `skillsLive` use up run 0:
 * a test that wants its own result in run 0 emits it instead of calling them.
 */
function fakeArea<T>(unused: T) {
  const runs: ((result: T) => void)[] = [];
  const probe = vi.fn<AreaRead<T>>((signal) => new Promise<T>((resolve) => {
    runs.push(resolve);
    signal.addEventListener("abort", () => { resolve(unused); }, { once: true });
  }));
  return { probe, runs, emit: (run: number, result: T): void => { runs[run]?.(result); } };
}

/** The app over fakes, on Home: 24 rows, 80 columns. `versions`, `mcp`, and `skills` are the three fake probes the test drives. */
export function drawHome(props: Partial<TuiProps> = {}, items: CatalogEntry[] = []) {
  const versions = fakeProbe();
  const mcp = fakeArea<McpResult>({ state: "not-checked" });
  const skills = fakeArea<SkillsResult>({ state: "not-checked" });
  const open = vi.fn<OpenSession>(async () => "opened");
  const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "the test did not expect a check" }));
  const reload = vi.fn(async (): Promise<TuiData> => ({ entries: items, notices: [] }));
  const tree = (
    <App
      {...SAVED_SETUP} entries={items} notices={[]} reload={reload} open={open} prepare={prepare}
      tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""}
      iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""}
      versions={versions.probe} mcp={mcp.probe} skills={skills.probe} height={24} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }} {...props}
    />
  );
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  /** Proof that Home takes keys: it has nothing a key can harmlessly change, so a version update is used (see `liveBy`). */
  const homeLive = async (): Promise<void> => {
    await vi.waitFor(() => { expect(versions.runs.length).toBeGreaterThan(0); }); // The first run starts with the first paint.
    await liveBy({ frame }, () => { versions.emit(versions.runs.length - 1, { provider: "opencode", installed: true }); }, /OpenCode\s+experimental\s+yes/);
  };
  /** Proof that the MCP servers area takes keys, the same way, with an MCP result. */
  const mcpLive = async (): Promise<void> => {
    await vi.waitFor(() => { expect(mcp.runs.length).toBeGreaterThan(0); }); // The run starts when the area opens.
    await liveBy({ frame }, () => { mcp.emit(mcp.runs.length - 1, { state: "not-checked" }); }, /not checked/);
  };
  /** Proof that the Skills area takes keys, the same way, with a skills result. */
  const skillsLive = async (): Promise<void> => {
    await vi.waitFor(() => { expect(skills.runs.length).toBeGreaterThan(0); }); // The run starts when the area opens.
    await liveBy({ frame }, () => { skills.emit(skills.runs.length - 1, { state: "not-checked" }); }, /Skills: not checked/);
  };
  return { ...view, tree, versions, mcp, skills, open, prepare, reload, frame, lines, homeLive, mcpLive, skillsLive, running: () => view.stdin.listenerCount("readable") > 0 };
}

/** `drawHome`, then the real `1` key into the Sessions area, ready for keys. */
export async function drawSessions(props: Partial<TuiProps> = {}, items: CatalogEntry[] = []) {
  const view = drawHome(props, items);
  await enterArea(view, view.tree);
  return view;
}

/** The text of the selected row of the list, or "" when the list is not drawn. */
export const selectedRow = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│ > ")) ?? "";

/**
 * Proof that the list takes keys: moves the selection to the other of two rows (Alpha and Beta), writing the key again on every
 * poll until it moved (it clamps at the ends, so repeating is harmless). Ink subscribes a screen's keys in a passive effect that can run after the frame
 * is written, so a key sent right after a screen change can be lost; this is the marker that makes the next key count.
 */
export async function listLive(view: { stdin: { write: (data: string) => void }; lines: () => string[] }): Promise<void> {
  const first = selectedRow(view);
  const key = first.includes("Beta") ? "k" : "j"; // The two rows are Alpha and Beta: go to the other one.
  await pressUntil(view.stdin, key, () => { expect(selectedRow(view)).not.toBe(first); });
}

/**
 * Proof that a screen with nothing a key can harmlessly change takes keys: a probe update is used. A render that comes after the
 * screen's first commit runs that commit's effects first (React flushes pending passive effects before it renders again), so once the update
 * shows, the screen's key subscription is in place.
 */
async function liveBy(view: { frame: () => string }, update: () => void, shows: RegExp): Promise<void> {
  update();
  await vi.waitFor(() => { expect(shows.test(view.frame())).toBe(true); });
}

export const here = (title: string, overrides: Partial<CatalogEntry> = {}): CatalogEntry => entry({ title, projectPath: FOLDER, ...overrides });
/** Home is the screen: its first area line is drawn. */
export const onHome = (view: { frame: () => string }): boolean => /1 Sessions/.test(view.frame());
/** The MCP servers area is the screen: its framed block is drawn. */
export const onMcp = (view: { frame: () => string }): boolean => /^╭─ MCP servers/m.test(view.frame());
/** The Skills area is the screen: its title line is drawn. */
export const onSkills = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.trimEnd() === " Skills");
/** The Home line of an area (`> 1 Sessions`, `  2 MCP servers`), selected or not, or "". */
export const areaLine = (view: { lines: () => string[] }, label: string): string => view.lines().find((line) => line.includes(label) && /^ [> ] \d /.test(line)) ?? "";

/** The Setup screen (the first start, or Home's Settings) is the screen: an option with its checkbox is drawn, which Home and the list never have. */
export const onSetup = (view: { lines: () => string[] }): boolean => view.lines().some((line) => /^ [> ] \[[x ]\] \S/.test(line));
/** The Setup screen's line for an option, as `> [x] Codex`, or "". */
export const setupOption = (view: { lines: () => string[] }, label: string): string => view.lines().find((line) => line.includes(label) && /\[[x ]\]/.test(line)) ?? "";
/** Proof that the Setup screen takes keys: `j` moves the focus down and clamps at the last option, so it is harmless to repeat. */
export async function setupLive(view: { stdin: { write: (data: string) => void }; lines: () => string[] }): Promise<void> {
  await pressUntil(view.stdin, "j", () => { expect(view.lines().find((line) => line.startsWith(" > "))).toContain("Read skills"); });
}
