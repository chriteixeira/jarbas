import { vi, expect } from "vitest";
import { render } from "ink-testing-library";
import type { CatalogEntry } from "../src/catalog/catalog.js";
import type { ItermAvailability, OpenInIterm } from "../src/launch/iterm.js";
import type { OpenInTmux, TmuxAvailability } from "../src/launch/tmux.js";
import type { OpenSession, PrepareOpen } from "../src/launch/open.js";
import type { McpResult } from "../src/inventory/mcp/mcp-read.js";
import type { AreaRead, VersionProbe, VersionUpdate } from "../src/inventory/probe.js";
import type { RunningRead, RunningSession, RunningStatus } from "../src/providers/running.js";
import type { SkillsResult } from "../src/inventory/skills/skills-read.js";
import type { AccountResult } from "../src/inventory/account/account-read.js";
import type { AccountsRead, OnAccount } from "../src/inventory/account/accounts-read.js";
import type { AccountProvider } from "../src/providers/account.js";
import { App } from "../src/tui/app.js";
import type { TuiData, TuiProps } from "../src/tui/app.js";
import { terminalsFor } from "./terminal-fixtures.js";
import { NO_BACKUP, NO_BACKUP_CREATE, SAVED_SETUP, enterArea, entry, pressUntil } from "./tui-fixtures.js";

export const FOLDER = "/home/me/project/jarbas";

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

/** One call of the fake account read: the CLI it was asked for (`only`, undefined for every CLI), its signal, how to answer and end it, and whether it has ended. */
interface AccountsRun {
  only: AccountProvider | undefined;
  signal: AbortSignal;
  onResult: OnAccount;
  end: () => void;
  ended: boolean;
}

/**
 * The account reads the test drives: `answer(run, provider, result)` reports one CLI of the run it names, and `end(run)` ends it (the read has
 * resolved, its child gone). An aborted run ends at once, as the real read does, unless the fake was made with `holdOnAbort`: it then stays open until
 * the test ends it, so a test can see what waits for the child to be gone.
 */
export function fakeAccounts({ holdOnAbort = false }: { holdOnAbort?: boolean } = {}) {
  const runs: AccountsRun[] = [];
  const read = vi.fn<AccountsRead>((signal, onResult, only) => new Promise<void>((resolve) => {
    const run: AccountsRun = { only, signal, onResult, ended: false, end: () => { run.ended = true; resolve(); } };
    runs.push(run);
    if (!holdOnAbort) signal.addEventListener("abort", () => { run.end(); }, { once: true });
  }));
  return {
    read, runs,
    answer: (run: number, provider: AccountProvider, result: AccountResult): void => { runs[run]?.onResult(provider, result); },
    end: (run: number): void => { runs[run]?.end(); },
    /** Answers the run's one CLI (`only`) and ends it: the overview's own read. */
    answerOnly: (run: number, result: AccountResult): void => {
      const own = runs[run];
      if (own?.only === undefined) throw new Error("the test answered a run that reads every CLI");
      own.onResult(own.only, result);
      own.end();
    },
  };
}

/**
 * A running read the test answers: `answer(run, ...)` settles the run it names, once, and `fail(run)` rejects it (the read should never reject; the hook
 * still copes). An aborted run stays open until the test answers it, so a late answer can be sent.
 */
export function fakeRunning() {
  const runs: { resolve: (sessions: RunningSession[]) => void; reject: (reason: Error) => void; signal: AbortSignal }[] = [];
  const read = vi.fn<RunningRead>((signal) => new Promise((resolve, reject) => { runs.push({ resolve, reject, signal }); }));
  return {
    read, runs,
    answer: (run: number, sessions: RunningSession[]): void => { runs[run]?.resolve(sessions); },
    fail: (run: number): void => { runs[run]?.reject(new Error("the test failed this read")); },
    signal: (run: number): AbortSignal | undefined => runs[run]?.signal,
  };
}

/** One running Claude Code session for `entry`, with `status`. */
export const runningOf = (entry: CatalogEntry, status: RunningStatus): RunningSession => ({ provider: "claude-code", nativeId: entry.nativeSessionId, pid: 4242, status });

/** The app's props a test may pass, plus the tmux and iTerm2 availabilities the terminals are built with (both unavailable when left out). */
export type AppProps = Partial<TuiProps> & { tmux?: TmuxAvailability; iterm?: ItermAvailability };

/**
 * The whole app over fakes, on Home: 24 rows, 80 columns, the folder `FOLDER` as `--path` scope, and no tmux or iTerm2. `versions`, `mcp`, `skills`,
 * and `accounts` are the fake probes the test drives (`accounts` is replaced by passing `accounts` as a prop). `entries` is the catalog the app starts with and the one a reload returns (unless `reload` is passed).
 * The terminals are built over `tmux` and `iterm` with the recording `openTmux` and `openIterm`. A suite that wants another size, scope, or probe passes it as a prop.
 */
export function drawApp({ tmux = { available: false, reason: "not inside tmux" }, iterm = { available: false, reason: "not in iTerm2" }, ...props }: AppProps = {}) {
  const versions = fakeProbe();
  const mcp = fakeArea<McpResult>({ state: "not-checked" });
  const skills = fakeArea<SkillsResult>({ state: "not-checked" });
  const accounts = fakeAccounts();
  const open = vi.fn<OpenSession>(async () => "opened");
  const prepare = vi.fn<PrepareOpen>(async () => ({ refusal: "the test did not expect a check" }));
  const openTmux = vi.fn<OpenInTmux>(async () => "the test did not expect a tmux open");
  const openIterm = vi.fn<OpenInIterm>(async () => "the test did not expect an iTerm2 open");
  const reload = vi.fn(async (): Promise<TuiData> => ({ entries: props.entries ?? [], notices: [] }));
  const tree = (
    <App
      {...SAVED_SETUP} entries={[]} notices={[]} reload={reload} open={open} prepare={prepare}
      terminals={terminalsFor(tmux, iterm, { tmux: openTmux, iterm: openIterm })}
      versions={versions.probe} mcp={mcp.probe} skills={skills.probe} accounts={accounts.read} backup={NO_BACKUP} backupCreate={NO_BACKUP_CREATE} height={24} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }} {...props}
    />
  );
  const view = render(tree);
  const frame = (): string => view.lastFrame() ?? "";
  const lines = (): string[] => frame().split("\n");
  const selected = (): string => /^│ ❯ .*$/m.exec(frame())?.[0] ?? "";
  /** Proof that Home takes keys: it has nothing a key can harmlessly change, so a version update is used (see `liveBy`). */
  const homeLive = async (): Promise<void> => {
    await vi.waitFor(() => { expect(versions.runs.length).toBeGreaterThan(0); }); // The first run starts with the first paint.
    // Home has no Installed column: the Version cell shows `checking` until the version check answers, so the answer is the update that shows.
    await liveBy({ frame }, () => {
      versions.emit(versions.runs.length - 1, { provider: "opencode", installed: true });
      versions.emit(versions.runs.length - 1, { provider: "opencode", version: { state: "not-checked" } });
    }, /OpenCode\s+experimental\s+not checked/);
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
  return { ...view, tree, versions, mcp, skills, accounts, open, prepare, openTmux, openIterm, reload, frame, lines, selected, homeLive, mcpLive, skillsLive, running: () => view.stdin.listenerCount("readable") > 0 };
}

/** `drawApp`, then the real `1` key into the Sessions area: the session list as most tests want it, ready for keys. */
export async function drawSessions(props: AppProps = {}) {
  const view = drawApp(props);
  await enterArea(view, view.tree);
  return view;
}

/** The text of the selected row of the list, or "" when the list is not drawn. */
export const selectedRow = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│ ❯ ")) ?? "";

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
export const onHome = (view: { frame: () => string }): boolean => /1 · Sessions/.test(view.frame());
/** The MCP servers area is the screen: its title line is drawn. */
export const onMcp = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.trimEnd() === " MCP servers");
/** The Skills area is the screen: its title line is drawn. */
export const onSkills = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.trimEnd() === " Skills");
/** The Home line of an area (`❯ 1 · Sessions  2 sessions`, `  2 · MCP servers`), selected or not, with the panel's border (or the page's indent) and the padding taken off, or "". */
export const areaLine = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.includes(label) && /^(?:│ | )[❯ ] \d /.test(candidate));
  return line === undefined ? "" : line.replace(/^(?:│ | )/, "").replace(/ *│?$/, "");
};

/** The Setup screen (the first start, or Home's Settings) is the screen: an option with its checkbox is drawn, which Home and the list never have. */
export const onSetup = (view: { lines: () => string[] }): boolean => view.lines().some((line) => /^(?:│ | )[❯ ] \[[x ]\] \S/.test(line));
/**
 * Proof that the Setup screen takes keys: `j` moves the focus down to the last option (Check for updates). On the first start it clamps there; on
 * Settings the Backup part's rows are below it, so a `j` that went too far is undone with `k`. Both are harmless to repeat, and the focus ends on the option.
 */
export async function setupLive(view: { stdin: { write: (data: string) => void }; lines: () => string[] }): Promise<void> {
  await vi.waitFor(() => {
    const focus = view.lines().find((line) => /^(?:│ | )❯ /.test(line)) ?? "";
    if (!focus.includes("Check for updates")) view.stdin.write(focus.includes("Restore from a backup") || focus.includes("Create a backup") ? "k" : "j");
    expect(focus).toContain("Check for updates");
  }, { timeout: 3000, interval: 50 });
}
