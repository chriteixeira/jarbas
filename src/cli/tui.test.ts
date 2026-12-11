import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, NOW, discovered, fakeLister, oldOpencodeLister } from "../../test/cli-harness.js";
import type { ResumeCommand } from "../launch/command.js";
import { osascriptArgv } from "../launch/iterm.js";
import type { OsascriptSpawn } from "../launch/iterm.js";
import { encodePayload } from "../launch/native-payload.js";
import type { SelfInvocation } from "../launch/self-command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import type { OpenRequest, Terminal, TerminalAction, TerminalActionId, TerminalId } from "../launch/terminal.js";
import type { SessionLister } from "../providers/types.js";
import { READ_TIMEOUT_MS } from "../inventory/probe.js";
import type { VersionUpdate } from "../inventory/probe.js";
import type { VersionSpawn } from "../inventory/check.js";
import type { FileRead, ReadConfigFile } from "../inventory/mcp/config-file.js";
import type { McpResult } from "../inventory/mcp/mcp-read.js";
import type { SkillFiles, SkillsResult } from "../inventory/skills/skills-read.js";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";
import { entryArgs } from "./program.js";
import { SYNC_ERROR_TEXTS } from "./sync.js";
import { NOT_A_TERMINAL, PATH_NOT_A_DIRECTORY, SCOPE_CONFLICT, TUI_HINT } from "./tui.js";
import { fakeId } from "../../test/native-ids.js";
import { OPTIONS } from "../config/setup.js";

const harness = new CliHarness();
beforeEach(async () => {
  await harness.setup();
  harness.stdout = "";
  harness.stderr = "";
});
afterEach(() => { vi.useRealTimers(); return harness.teardown(); });

const CLAUDE = "/opt/jarbas-test/bin/claude";
const ALL_OFFERED = [...OPTIONS];

async function run(deps: Parameters<CliHarness["program"]>[0], ...args: string[]): Promise<void> {
  await harness.program(deps).parseAsync(["node", "jarbas", ...args]);
}

/** Runs `jarbas tui` with a fake screen and returns the props the screen received. */
async function openTui(deps: Parameters<CliHarness["program"]>[0] = {}, ...args: string[]): Promise<TuiProps> {
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  await run({ runTui, isTerminal: () => true, ...deps }, ...args, "tui");
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return props;
}

/**
 * Runs `jarbas tui` and then what the screen does right after its first draw when the CLI asks for it (`syncOnMount`): the start-up sync,
 * `reload(false)`. Returns the props with the data the screen shows once that sync has ended.
 */
async function openAndStart(deps: Parameters<CliHarness["program"]>[0] = {}, ...args: string[]): Promise<TuiProps> {
  const props = await openTui(deps, ...args);
  return props.syncOnMount === true ? { ...props, ...(await props.reload(false)) } : props;
}

/** The setup of a person who checked every CLI and Read sessions. */
const grant = (): Promise<void> => harness.enable(["claude-code", "codex", "opencode"]);

describe("jarbas tui", () => {
  it("refuses to start without an interactive terminal, before syncing", async () => {
    await grant();
    const runTui = vi.fn(async () => undefined);
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    await expect(run({ runTui, listers: [lister] }, "tui")).rejects.toThrow(NOT_A_TERMINAL);
    expect(runTui).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("passes every catalog entry, archived ones included, to the screen", async () => {
    await run({}, "add", "--provider", "codex", "--session-id", fakeId("s-1", "codex"), "--project", ".", "--title", "First");
    await run({}, "add", "--provider", "claude-code", "--session-id", fakeId("s-2", "claude-code"), "--project", ".", "--title", "Second");
    const id = /^(\S+) \[claude-code\]/m.exec(harness.stdout)?.[1] ?? "";
    await run({}, "archive", id);

    const props = await openTui();
    expect(props.entries.map((entry) => entry.title).sort()).toEqual(["First", "Second"]);
  });

  it("leaves an unknown provider's entry, written by a newer version, out of what the screen shows and counts", async () => {
    await run({}, "add", "--provider", "codex", "--session-id", fakeId("s-1", "codex"), "--project", ".", "--title", "First");
    const catalog = (await harness.readJson(harness.catalogFile)) as { entries: unknown[] };
    const foreign = { id: "00000000-0000-4000-8000-0000000000f1", provider: "gemini", title: "Foreign" };
    await fs.writeFile(harness.catalogFile, JSON.stringify({ ...catalog, version: 3, entries: [foreign, ...catalog.entries] }));

    const props = await openTui();
    expect(props.entries.map((entry) => entry.title)).toEqual(["First"]);
    expect((await props.reload(true)).entries.map((entry) => entry.title)).toEqual(["First"]);
  });

  it("reads the catalog named by --catalog before the command", async () => {
    await run({}, "--catalog", "other.json", "add", "--provider", "codex", "--session-id", fakeId("s-1", "codex"), "--project", ".", "--title", "Elsewhere");
    expect((await openTui({}, "--catalog", "other.json")).entries.map((entry) => entry.title)).toEqual(["Elsewhere"]);
    expect((await openTui()).entries).toEqual([]);
  });

  it("passes the injected home to the screen, for the Details box", async () => {
    expect((await openTui()).home).toBe(harness.home);
  });

  it("runs nothing before the first save: no sync, no status text, nothing written, and the screen is told there is no saved setup", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    const props = await openTui({ listers: [lister] });
    expect(props.setup).toBeUndefined();
    expect(props.syncOnMount).toBe(false);
    expect(list).not.toHaveBeenCalled();
    expect(props.notices).toEqual([]);
    expect(props.entries).toEqual([]);
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
    expect(harness.stderr + harness.stdout).toBe("");
  });

  it("finds the CLIs on PATH for the Setup screen without starting anything: a missing, hung, or throwing detection, or one without an absolute path, is not found", async () => {
    const make = (provider: SessionLister["provider"], detect: SessionLister["detect"]): SessionLister => ({ provider, detect, list: async () => ({ sessions: [], skipped: 0 }) });
    const at = (name: string) => async () => ({ cli: "found" as const, path: `/opt/jarbas-test/bin/${name}` });
    const props = await openTui({ listers: [make("claude-code", at("claude")), make("codex", () => new Promise(() => undefined)), make("opencode", async () => { throw new Error("secret"); })], detectTimeoutMs: 20 });
    expect([...props.installed]).toEqual(["claude-code"]);
    const other = await openTui({ listers: [make("claude-code", async () => ({ cli: "not-found" })), make("codex", at("codex")), make("opencode", async () => ({ cli: "found", path: "relative/opencode" }))] });
    expect([...other.installed]).toEqual(["codex"]);
  });

  it("passes the saved choice to the screen, and saves a new one with its time, replacing the first only when asked", async () => {
    await harness.enable(["codex"], ["mcp"]);
    const props = await openTui({ listers: [] });
    expect(props.setup).toEqual({ clis: ["codex"], features: ["mcp"] });
    await props.saveSetup({ clis: ["claude-code", "codex"], features: ["sync"] });
    expect((await harness.readJson(harness.configFile) as { setup: unknown }).setup).toEqual({ saved: true, clis: ["claude-code", "codex"], features: ["sync"], offered: ALL_OFFERED, savedAt: NOW });
    expect((await openTui({ listers: [] })).setup).toEqual({ clis: ["claude-code", "codex"], features: ["sync"] });
  });

  describe("Sync on start, the sync mode of the Setup screen", () => {
    const config = (): Promise<unknown> => harness.readJson(harness.configFile);
    const written = (mode: "auto" | "manual", features: string[] = ["sync"]) => ({
      version: 3, discovery: { syncMode: mode, include: [], exclude: [] }, setup: { saved: true, clis: ["claude-code"], features, offered: ALL_OFFERED, savedAt: NOW }, checkUpdates: false,
    });

    it("starts checked when nothing is stored, and shows the stored mode otherwise, saved or not", async () => {
      expect((await openTui({ listers: [] })).syncOnStart).toBe(true);
      await run({}, "config", "sync-mode", "manual");
      expect((await openTui({ listers: [] })).syncOnStart).toBe(false); // No setup saved yet: the stored mode is what the screen shows.
      await harness.enable(["codex"], ["mcp"]);
      expect((await openTui({ listers: [] })).syncOnStart).toBe(false);
      await run({}, "config", "sync-mode", "auto");
      expect((await openTui({ listers: [] })).syncOnStart).toBe(true);
    });

    it("writes the setup and the mode in one config write, exactly, for on and for off", async () => {
      const props = await openTui({ listers: [] });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true);
      expect(await config()).toEqual(written("auto"));
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, false);
      expect(await config()).toEqual(written("manual"));
      await props.saveSetup({ clis: ["claude-code"], features: [] }, false);
      expect(await config()).toEqual(written("manual", []));
    });

    it("leaves the mode and the filters as they are when the save names no mode (a turn-on from a page), and keeps the filters when it does", async () => {
      await run({}, "config", "sync-mode", "manual");
      await run({}, "config", "include", "add", harness.project);
      const include = [await fs.realpath(harness.project)];
      const props = await openTui({ listers: [] });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] });
      expect(await config()).toEqual({ ...written("manual"), discovery: { syncMode: "manual", include, exclude: [] } });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true);
      expect(await config()).toEqual({ ...written("auto"), discovery: { syncMode: "auto", include, exclude: [] } });
    });

    it("agrees with `jarbas config sync-mode` both ways: the command shows on the next start, and a save from the screen shows in the config", async () => {
      await run({}, "config", "sync-mode", "manual");
      expect((await openTui({ listers: [] })).syncOnStart).toBe(false);
      const props = await openTui({ listers: [] });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true);
      harness.stdout = "";
      await run({}, "config", "show");
      expect((JSON.parse(harness.stdout) as { discovery: { syncMode: string } }).discovery.syncMode).toBe("auto");
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, false);
      harness.stdout = "";
      await run({}, "config", "show");
      expect((JSON.parse(harness.stdout) as { discovery: { syncMode: string } }).discovery.syncMode).toBe("manual");
      expect((await openTui({ listers: [] })).syncOnStart).toBe(false);
    });

    it("refreshes after a save with it off without syncing, `r` still syncs, and the next start starts without a sync and shows it unchecked", async () => {
      const { lister, list } = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
      const props = await openTui({ listers: [lister] });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, false);
      expect((await props.reload(false)).sync).toEqual({ kind: "manual" });
      expect(list).not.toHaveBeenCalled();
      expect((await props.reload(true)).sync).toEqual({ kind: "finished", at: NOW });
      expect(list).toHaveBeenCalledOnce();
      const restarted = await openAndStart({ listers: [lister] });
      expect(restarted.syncOnStart).toBe(false);
      expect(restarted.sync).toEqual({ kind: "manual" });
      expect(list).toHaveBeenCalledOnce();
    });

    it("refreshes after a save with it on by syncing, and the next start syncs too and shows it checked", async () => {
      await run({}, "config", "sync-mode", "manual");
      const { lister, list } = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
      const props = await openTui({ listers: [lister] });
      await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true);
      expect((await props.reload(false)).sync).toEqual({ kind: "finished", at: NOW });
      expect(list).toHaveBeenCalledOnce();
      const restarted = await openAndStart({ listers: [lister] });
      expect(restarted.syncOnStart).toBe(true);
      expect(restarted.sync).toEqual({ kind: "finished", at: NOW });
      expect(list).toHaveBeenCalledTimes(2);
    });
  });

  it("saves the first choice from the screen, and the refresh after it obeys the sync mode: it syncs in auto mode, and not in manual mode", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
    const props = await openTui({ listers: [lister] });
    await props.saveSetup({ clis: ["claude-code"], features: ["sync"] }, true);
    expect((await props.reload(false)).sync).toEqual({ kind: "finished", at: NOW });
    expect(list).toHaveBeenCalledOnce();
    await run({}, "config", "sync-mode", "manual");
    expect((await props.reload(false)).sync).toEqual({ kind: "manual" });
    expect(list).toHaveBeenCalledOnce();
  });

  it("puts the fixed not-set-up text, nothing else, on a reload while the setup is not saved, and syncs nothing", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    const props = await openTui({ listers: [lister] });
    expect((await props.reload(true)).notices).toEqual([TUI_HINT]);
    expect(TUI_HINT).not.toContain("--no-sync");
    expect(list).not.toHaveBeenCalled();
  });

  it("draws the screen before any lister is asked, with the stored entries, and leaves the start-up sync to the screen", async () => {
    await grant();
    await run({}, "add", "--provider", "claude-code", "--session-id", fakeId("s-0"), "--project", ".", "--title", "Stored");
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { nativeTitle: "Found at start", projectPath: harness.project })]);
    let listedBeforeDraw = -1;
    const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => { listedBeforeDraw = list.mock.calls.length; return undefined; });
    await run({ runTui, isTerminal: () => true, listers: [lister] }, "tui");
    const props = runTui.mock.calls[0]?.[0];
    if (!props) throw new Error("the screen was not started");
    expect(listedBeforeDraw).toBe(0);
    expect(list).not.toHaveBeenCalled();
    expect(props.syncOnMount).toBe(true);
    expect(props.entries.map((entry) => entry.title)).toEqual(["Stored"]);
    expect(props.notices).toEqual([]);
    // The screen's start-up sync is the reload that obeys Sync on start.
    const started = await props.reload(false);
    expect(list).toHaveBeenCalledOnce();
    expect(started.sync).toEqual({ kind: "finished", at: NOW });
    expect(started.entries.map((entry) => entry.native?.title ?? entry.title).sort()).toEqual(["Found at start", "Stored"]);
  });

  it("asks no lister at start with Read sessions unchecked: the start-up sync has nothing to sync", async () => {
    await harness.enable(["claude-code"], []);
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
    const props = await openTui({ listers: [lister] });
    expect(list).not.toHaveBeenCalled();
    expect(await props.reload(false)).toMatchObject({ notices: [], sync: { kind: "nothing" } });
    expect(list).not.toHaveBeenCalled();
  });

  it("allows nothing with a config that cannot be read: no lister is asked, the Setup screen is first, and the fixed text is the notice", async () => {
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, "not json");
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    const props = await openTui({ listers: [lister] });
    expect(props.setup).toBeUndefined();
    expect(props.syncOnMount).toBe(false);
    expect(props.notices).toEqual([SYNC_ERROR_TEXTS.failed]);
    expect(list).not.toHaveBeenCalled();
  });

  it("syncs first, like list, and passes sync problems as notices instead of writing them", async () => {
    await grant();
    const list = vi.fn(async () => { throw Object.assign(new Error("secret prompt text"), { code: "E_LISTING" }); });
    const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found" }), list };
    const props = await openAndStart({ listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    expect(props.notices).toEqual(["sync skipped, claude-code listing failed (Error, code E_LISTING)"]);
    expect(harness.stderr).toBe("");
  });

  it("puts a fixed text, never the error message or a file path, on the status line when the sync cannot run", async () => {
    await grant();
    const { lister } = fakeLister([discovered(fakeId("s1"))]);
    await fs.writeFile(`${harness.catalogFile}.lock`, "owned by another writer");
    const locked = await openAndStart({ listers: [lister] });
    expect(locked.notices).toEqual([SYNC_ERROR_TEXTS.locked]);
    await fs.rm(`${harness.catalogFile}.lock`);
    await fs.writeFile(harness.configFile, "not json");
    const unusable = await openTui({ listers: [lister] });
    expect(unusable.notices).toEqual([SYNC_ERROR_TEXTS.failed]);
    expect(JSON.stringify([locked.notices, unusable.notices])).not.toContain(harness.home);
    expect(harness.stderr).toBe("");
  });

  it("puts the short status line text for a sync warning on the status line, not the long one that list prints", async () => {
    await grant();
    await run({ listers: [fakeLister([discovered(fakeId("s1"))]).lister] }, "sync");
    harness.stderr = "";
    const props = await openAndStart({ listers: [fakeLister([]).lister] });
    expect(props.notices).toEqual(["Sync warning: claude-code listed no sessions; existing entries were kept."]);
    expect(harness.stderr).toBe("");
  });

  it("passes the fixed OpenCode upgrade notice as a notice, not as a sync failure", async () => {
    await harness.enable(["opencode"]);
    const props = await openAndStart({ listers: [oldOpencodeLister().lister] });
    expect(props.notices).toEqual(["OpenCode 2.0 or newer is needed"]);
    expect(props.notices[0]?.length).toBeLessThanOrEqual(78);
    expect(harness.stderr).toBe("");
  });

  it("tells the screen what the sync came to, for the sync line on Home", async () => {
    await grant();
    const ran = await openAndStart({ listers: [fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]).lister] });
    expect(ran.sync).toEqual({ kind: "finished", at: NOW });
    // A reload reports the same way, with the time of its own run.
    expect((await ran.reload(true)).sync).toEqual({ kind: "finished", at: NOW });
    // Checked, but the provider's program is not on PATH: no provider could be listed.
    await run({}, "config", "cli", "claude-code", "off");
    const codexMissing: SessionLister = { provider: "codex", needsCli: true, detect: async () => ({ cli: "not-found" }), list: async () => ({ sessions: [], skipped: 0 }) };
    expect((await openAndStart({ listers: [codexMissing] })).sync).toEqual({ kind: "nothing" });
    await run({}, "config", "sync-mode", "manual");
    expect((await openAndStart({ listers: [codexMissing] })).sync).toEqual({ kind: "manual" });
  });

  it("syncs again and reads the catalog again on reload", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { nativeTitle: "Found later", projectPath: harness.project })]);
    const props = await openAndStart({ listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    const again = await props.reload(true);
    expect(list).toHaveBeenCalledTimes(2);
    expect(again.notices).toEqual([]);
    expect(again.entries.map((entry) => entry.native?.title)).toEqual(["Found later"]);
    expect(harness.stderr).toBe("");
  });

  describe("in sync mode manual", () => {
    const manual = (): Promise<void> => run({}, "config", "sync-mode", "manual");

    it("does not sync at start-up", async () => {
      await grant();
      await manual();
      const { lister, list } = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
      const props = await openTui({ listers: [lister] });
      expect(props.syncOnMount).toBe(true);
      expect(await props.reload(false)).toEqual({ notices: [], sync: { kind: "manual" }, entries: [] });
      expect(list).not.toHaveBeenCalled();
    });

    it("syncs on reload (the r key is an explicit request) and shows what was found", async () => {
      await grant();
      await manual();
      const { lister, list } = fakeLister([discovered(fakeId("s1"), { nativeTitle: "Found by r", projectPath: harness.project })]);
      const props = await openTui({ listers: [lister] });
      const again = await props.reload(true);
      expect(list).toHaveBeenCalledOnce();
      expect(again.entries.map((entry) => entry.native?.title)).toEqual(["Found by r"]);
      expect(again.notices).toEqual([]);
    });

    it("still lists only the checked providers", async () => {
      await harness.enable(["claude-code"]);
      await manual();
      const checked = fakeLister([discovered(fakeId("s1"), { projectPath: harness.project })]);
      const unchecked: SessionLister = { provider: "codex", detect: async () => ({ cli: "found" }), list: vi.fn(async () => ({ sessions: [], skipped: 0 })) };
      const props = await openTui({ listers: [checked.lister, unchecked] });
      await props.reload(true);
      expect(checked.list).toHaveBeenCalledOnce();
      expect(unchecked.list).not.toHaveBeenCalled();
    });

  });

  it("opens with the injected launch spawn and the path that the lister detected", async () => {
    const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
    const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };
    await run({}, "add", "--provider", "claude-code", "--session-id", "7a7a7a7a-0000-4000-8000-000000000007", "--project", ".", "--title", "Open me");
    const props = await openTui({ listers: [lister], launchSpawn: spawn });
    const entry = props.entries[0];
    if (!entry) throw new Error("no entry");
    const line = await props.open(entry, async (handOver) => { await handOver(); });
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "7a7a7a7a-0000-4000-8000-000000000007"], cwd: harness.project });
    expect(line).toBe("claude exited with code 0.");
  });

  it("refuses to open when no lister finds the CLI", async () => {
    const spawn = vi.fn((): ChildOutcome => ({ status: 0, signal: null, failed: false }));
    await run({}, "add", "--provider", "codex", "--session-id", fakeId("t-1", "codex"), "--project", ".", "--title", "Codex one");
    const props = await openTui({ listers: [], launchSpawn: spawn });
    const entry = props.entries[0];
    if (!entry) throw new Error("no entry");
    expect(await props.open(entry, async (handOver) => { await handOver(); })).toBe("Cannot open: codex was not found on PATH.");
    expect(spawn).not.toHaveBeenCalled();
    expect(path.isAbsolute(entry.projectPath)).toBe(true);
  });
});

describe("jarbas tui, Here quit Jarbas after", () => {
  const launch = { command: { command: CLAUDE, args: ["--resume", "7a7a7a7a-0000-4000-8000-000000000007"], cwd: "/work/app" }, program: "claude" };
  const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };

  /** Runs `tui` where the screen exits with `result`, and records the order of events and the exit code. */
  async function quitAfter(outcome: ChildOutcome | (() => ChildOutcome), result: TuiResult | null = { launch }) {
    const events: string[] = [];
    const codes: number[] = [];
    const spawn = vi.fn((): ChildOutcome => {
      events.push("spawn");
      return typeof outcome === "function" ? outcome() : outcome;
    });
    const runTui = vi.fn(async (): Promise<TuiResult | undefined> => {
      events.push("screen");
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push("screen gone");
      return result ?? undefined;
    });
    await run({ runTui, isTerminal: () => true, launchSpawn: spawn, listers: [lister], setExitCode: (code) => { codes.push(code); } }, "tui");
    return { events, codes, spawn };
  }

  it("starts the command only after the screen has gone, with the exact command, and exits with the child's code", async () => {
    const { events, codes, spawn } = await quitAfter({ status: 3, signal: null, failed: false });
    expect(events).toEqual(["screen", "screen gone", "spawn"]);
    expect(spawn).toHaveBeenCalledExactlyOnceWith(launch.command);
    expect(codes).toEqual([3]);
  });

  it.each<[string, ChildOutcome, number]>([
    ["130 for SIGINT", { status: null, signal: "SIGINT", failed: false }, 130],
  ])("exits with %s", async (_label, outcome, code) => {
    expect((await quitAfter(outcome)).codes).toEqual([code]);
  });

  it("prints nothing of its own when the child ends, whatever the code", async () => {
    await quitAfter({ status: 9, signal: null, failed: false });
    await quitAfter({ status: null, signal: "SIGTERM", failed: false });
    expect(harness.stdout).toBe("");
    expect(harness.stderr).toBe("");
  });

  it("says that the program could not be started, with a fixed text, and exits with 1", async () => {
    const { codes } = await quitAfter(() => { throw new Error(`cannot run ${CLAUDE} 7a7a7a7a-0000-4000-8000-000000000007`); });
    expect(codes).toEqual([1]);
    expect(harness.stderr).toBe("claude could not be started.\n");
    expect(harness.stderr).not.toContain("7a7a7a7a-0000-4000-8000-000000000007");
    expect(harness.stdout).toBe("");
  });

  it("keeps the no-op SIGINT and SIGQUIT handlers in place while the child runs, and removes them after", async () => {
    const before = process.listenerCount("SIGINT") + process.listenerCount("SIGQUIT");
    let during = -1;
    await quitAfter(() => { during = process.listenerCount("SIGINT") + process.listenerCount("SIGQUIT"); return { status: 0, signal: null, failed: false }; });
    expect(during).toBe(before + 2);
    expect(process.listenerCount("SIGINT") + process.listenerCount("SIGQUIT")).toBe(before);
  });

  it("starts nothing and sets no exit code when the user quits without opening", async () => {
    const { events, codes, spawn } = await quitAfter({ status: 0, signal: null, failed: false }, null);
    expect(events).toEqual(["screen", "screen gone"]);
    expect(spawn).not.toHaveBeenCalled();
    expect(codes).toEqual([]);
  });

  it("gives the screen a check that refuses with the same fixed texts and starts nothing", async () => {
    const spawn = vi.fn((): ChildOutcome => ({ status: 0, signal: null, failed: false }));
    await run({}, "add", "--provider", "claude-code", "--session-id", "7a7a7a7a-0000-4000-8000-000000000007", "--project", ".", "--title", "Open me");
    const props = await openTui({ listers: [lister], launchSpawn: spawn });
    const item = props.entries[0];
    if (!item) throw new Error("no entry");
    expect(await props.prepare(item)).toEqual({ command: { command: CLAUDE, args: ["--resume", "7a7a7a7a-0000-4000-8000-000000000007"], cwd: harness.project }, program: "claude" });
    expect(await props.prepare({ ...item, missing: true })).toEqual({ refusal: "Cannot open: this session is marked missing. Run `jarbas sync` again." });
    expect(await props.prepare({ ...item, nativeSessionId: "-x" })).toEqual({ refusal: "Cannot open: this session has an ID that Jarbas does not accept." });
    expect(await props.prepare({ ...item, projectPath: path.join(harness.project, "gone") })).toEqual({ refusal: "Cannot open: the project directory no longer exists or is not a directory." });
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("jarbas tui, session existence check", () => {
  it("gives the screen's check the provider's exists, so every open target refuses a session that is gone, and starts nothing", async () => {
    const spawn = vi.fn((): ChildOutcome => ({ status: 0, signal: null, failed: false }));
    const exists = vi.fn(async () => false);
    const gone: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }), exists };
    await run({}, "add", "--provider", "claude-code", "--session-id", "8b8b8b8b-0000-4000-8000-000000000008", "--project", ".", "--title", "Gone");
    const props = await openTui({ listers: [gone], launchSpawn: spawn });
    const item = props.entries[0];
    if (!item) throw new Error("no entry");
    expect(await props.prepare(item)).toEqual({ refusal: "Cannot open: this session no longer exists in Claude Code." });
    expect(exists).toHaveBeenCalledExactlyOnceWith("8b8b8b8b-0000-4000-8000-000000000008", harness.project);
    expect(spawn).not.toHaveBeenCalled();
  });
});

/** The terminal `id` the screen received. */
function terminalOf(props: TuiProps, id: TerminalId): Terminal {
  const found = props.terminals.find((terminal) => terminal.id === id);
  if (!found) throw new Error(`the screen has no ${id} terminal`);
  return found;
}

/** The terminal action `id` the screen received. */
function actionOf(props: TuiProps, id: TerminalActionId): TerminalAction {
  const found = props.terminals.flatMap((terminal) => terminal.actions).find((action) => action.id === id);
  if (!found) throw new Error(`the screen has no ${id} action`);
  return found;
}

describe("jarbas tui, tmux targets", () => {
  const INSIDE = { TMUX: "/private/tmp/tmux-test/default,1,0", TMUX_PANE: "%7" };
  const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };
  /** The checked request for `command`, as the screen builds it: tmux starts the command, the native request is not read. */
  const tmuxRequest = (command: ResumeCommand): OpenRequest => ({ command, native: { cwd: command.cwd, provider: "claude-code", id: command.args[1] ?? "", cliPath: command.command } });

  /** A directory with an executable file named tmux, to be put on the injected PATH. Nothing runs it. */
  async function binWithTmux(): Promise<{ dir: string; tmux: string }> {
    const dir = path.join(harness.project, "bin");
    await fs.mkdir(dir, { recursive: true });
    const tmux = path.join(dir, "tmux");
    await fs.writeFile(tmux, "#!/bin/sh\n", { mode: 0o755 });
    return { dir, tmux };
  }

  it("passes the tmux targets as unavailable, not inside tmux, when the injected environment has no TMUX", async () => {
    const props = await openTui({ env: { PATH: (await binWithTmux()).dir } });
    expect(terminalOf(props, "tmux").availability).toEqual({ available: false, reason: "not inside tmux" });
  });

  it("uses the injected environment and never the real one, which may be a tmux session", async () => {
    expect(terminalOf(await openTui(), "tmux").availability).toEqual({ available: false, reason: "not inside tmux" });
  });

  it("passes tmux as not found when inside tmux and PATH has no tmux", async () => {
    const props = await openTui({ env: { ...INSIDE, PATH: path.join(harness.project, "empty") } });
    expect(terminalOf(props, "tmux").availability).toEqual({ available: false, reason: "tmux not found" });
  });

  it("passes tmux as available with the detected absolute path and the pane when inside tmux and PATH has tmux", async () => {
    const { dir, tmux } = await binWithTmux();
    const props = await openTui({ env: { ...INSIDE, PATH: dir } });
    expect(terminalOf(props, "tmux").availability).toEqual({ available: true, tmuxPath: tmux, pane: "%7" });
  });

  it("gives the screen an opener that starts tmux through the injected spawn with the exact array, and nothing else", async () => {
    const { dir, tmux } = await binWithTmux();
    const tmuxSpawn = vi.fn(async () => true);
    const native = vi.fn((): ChildOutcome => ({ status: 0, signal: null, failed: false }));
    const props = await openTui({ env: { ...INSIDE, PATH: dir }, tmuxSpawn, launchSpawn: native, listers: [lister] });
    const command = { command: CLAUDE, args: ["--resume", "7a7a7a7a-0000-4000-8000-000000000007"], cwd: "/work/app" };
    expect(await actionOf(props, "tmux-window").open(tmuxRequest(command))).toBe("Opened in a new tmux window.");
    expect(await actionOf(props, "tmux-split").open(tmuxRequest(command))).toBe("Opened in a new tmux split.");
    expect(tmuxSpawn.mock.calls).toEqual([
      [[tmux, "new-window", "-n", "jarbas", "-c", "/work/app", "--", CLAUDE, "--resume", "7a7a7a7a-0000-4000-8000-000000000007"]],
      [[tmux, "split-window", "-h", "-t", "%7", "-c", "/work/app", "--", CLAUDE, "--resume", "7a7a7a7a-0000-4000-8000-000000000007"]],
    ]);
    expect(native).not.toHaveBeenCalled();
  });

  it("gives the fixed failure text, and starts nothing, when tmux is not available", async () => {
    const tmuxSpawn = vi.fn(async () => true);
    const props = await openTui({ tmuxSpawn });
    expect(await actionOf(props, "tmux-window").open(tmuxRequest({ command: CLAUDE, args: ["--resume", "x"], cwd: "/work/app" }))).toBe("Cannot open in tmux: the new window could not be created.");
    expect(tmuxSpawn).not.toHaveBeenCalled();
  });
});

describe("jarbas tui, iTerm2 targets", () => {
  const NODE = "/opt/jarbas-test/node/bin/node";
  const ENTRY = "/opt/jarbas-test/repo/dist/bin/jarbas.js";
  const DEV_ENTRY = "/opt/jarbas-test/repo/bin/jarbas.ts";
  const TSX_LOADER = "/opt/jarbas-test/repo/node_modules/tsx/dist/loader.mjs";
  const IN_ITERM = { LC_TERMINAL: "iTerm2" };
  const REQUEST = { cwd: "/work/app", provider: "claude-code" as const, id: "7a7a7a7a-0000-4000-8000-000000000007", cliPath: CLAUDE };
  /** The checked request as the screen builds it: iTerm2 sends the native request, the command is not read. */
  const OPEN: OpenRequest = { command: { command: CLAUDE, args: ["--resume", REQUEST.id], cwd: REQUEST.cwd }, native: REQUEST };
  const built: SelfInvocation = { execPath: NODE, entry: ENTRY, execArgv: [] };
  const dev: SelfInvocation = { execPath: NODE, entry: DEV_ENTRY, execArgv: ["--import", "file:///opt/jarbas-test/repo/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/loader.mjs"] };

  it("passes the iTerm2 targets as available on macOS in iTerm2 with osascript, and checks only osascript then the self files", async () => {
    const isFile = vi.fn<(file: string) => Promise<boolean>>(async () => true);
    const props = await openTui({ platform: "darwin", env: IN_ITERM, isFile, self: built });
    expect(terminalOf(props, "iterm").availability).toEqual({ available: true });
    expect(isFile.mock.calls.map(([file]) => file)).toEqual(["/usr/bin/osascript", NODE, ENTRY]);
  });

  it.each<[string, Parameters<CliHarness["program"]>[0]]>([
    ["over ssh with SSH_CONNECTION", { platform: "darwin", env: { ...IN_ITERM, SSH_CONNECTION: "10.0.0.2 51234 10.0.0.9 22" } }],
  ])("passes them as unavailable, not in iTerm2, %s", async (_name, deps) => {
    const isFile = vi.fn(async () => true);
    const props = await openTui({ isFile, self: built, ...deps });
    expect(terminalOf(props, "iterm").availability).toEqual({ available: false, reason: "not in iTerm2" });
  });

  it("never looks at the file system for them outside iTerm2", async () => {
    const isFile = vi.fn(async () => true);
    await openTui({ platform: "darwin", env: {}, isFile, self: built });
    expect(isFile).not.toHaveBeenCalled();
  });

  it("uses the injected environment and never the real one, which may be iTerm2", async () => {
    expect(terminalOf(await openTui({ platform: "darwin" }), "iterm").availability).toEqual({ available: false, reason: "not in iTerm2" });
  });

  it.each<[string, SelfInvocation, string]>([
    ["built", built, `${NODE} ${ENTRY} open-native`],
    ["dev", dev, `${NODE} --import ${TSX_LOADER} ${DEV_ENTRY} open-native`],
  ])("gives the screen an opener that sends the %s command text through the injected osascript spawn", async (_name, self, prefix) => {
    const osascriptSpawn = vi.fn<OsascriptSpawn>(async () => "ok");
    const props = await openTui({ platform: "darwin", env: IN_ITERM, isFile: async () => true, self, osascriptSpawn });
    expect(await actionOf(props, "iterm-tab").open(OPEN)).toBe("Opened in a new iTerm2 tab.");
    expect(await actionOf(props, "iterm-window").open(OPEN)).toBe("Opened in a new iTerm2 window.");
    const hex = encodePayload(REQUEST) ?? "";
    expect(osascriptSpawn.mock.calls).toEqual([[osascriptArgv("tab", `${prefix} ${hex}`)], [osascriptArgv("window", `${prefix} ${hex}`)]]);
  });

  it("refuses with the install path text when a file that starts Jarbas again is missing or its path is unsafe", async () => {
    for (const deps of [
      { self: dev, isFile: async (file: string) => file !== TSX_LOADER },
      { self: { ...built, entry: "/Users/me/My Apps/jarbas/dist/bin/jarbas.js" }, isFile: async () => true },
    ]) {
      const osascriptSpawn = vi.fn<OsascriptSpawn>(async () => "ok");
      const props = await openTui({ platform: "darwin", env: IN_ITERM, osascriptSpawn, ...deps });
      expect(await actionOf(props, "iterm-tab").open(OPEN)).toBe("Cannot open in iTerm2: Jarbas's install path is not supported.");
      expect(osascriptSpawn).not.toHaveBeenCalled();
    }
  });

  it("gives the fixed failure text, and starts nothing, when iTerm2 is not available", async () => {
    const osascriptSpawn = vi.fn<OsascriptSpawn>(async () => "ok");
    const props = await openTui({ osascriptSpawn, self: built, isFile: async () => true });
    expect(await actionOf(props, "iterm-window").open(OPEN)).toBe("Cannot open in iTerm2: the new window could not be created.");
    expect(osascriptSpawn).not.toHaveBeenCalled();
  });
});

describe("jarbas tui, scope", () => {
  /** Runs `tui` with its own options after the command and returns the props the screen received. */
  async function openScoped(deps: Parameters<CliHarness["program"]>[0], ...tuiArgs: string[]): Promise<TuiProps> {
    const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
    await run({ runTui, isTerminal: () => true, ...deps }, "tui", ...tuiArgs);
    const props = runTui.mock.calls[0]?.[0];
    if (!props) throw new Error("the screen was not started");
    return props;
  }

  async function folder(name: string): Promise<string> {
    const directory = path.join(harness.project, name);
    await fs.mkdir(directory, { recursive: true });
    return fs.realpath(directory);
  }

  it("starts on the invocation folder by default", async () => {
    expect((await openScoped({})).scope).toEqual({ folder: harness.project, mode: "here" });
  });

  it("resolves the invocation folder to its real path, once", async () => {
    const real = await folder("real");
    const link = path.join(harness.project, "link");
    await fs.symlink(real, link);
    expect((await openScoped({ cwd: link })).scope).toEqual({ folder: real, mode: "here" });
  });

  it("--global starts on the whole machine and keeps the invocation folder for the s key", async () => {
    expect((await openScoped({}, "--global")).scope).toEqual({ folder: harness.project, mode: "global" });
  });

  it("--path takes a folder relative to the invocation directory, as a real path", async () => {
    const sub = await folder("sub/deeper");
    expect((await openScoped({}, "--path", "sub/deeper")).scope).toEqual({ folder: sub, mode: "path" });
    expect((await openScoped({}, `--path=${sub}`)).scope).toEqual({ folder: sub, mode: "path" });
    expect((await openScoped({}, "--path", ".")).scope).toEqual({ folder: harness.project, mode: "path" });
    expect((await openScoped({}, "--path", "sub/../sub/deeper/")).scope).toEqual({ folder: sub, mode: "path" });
  });

  it("--path follows a symbolic link to the real folder", async () => {
    const real = await folder("real");
    await fs.symlink(real, path.join(harness.project, "link"));
    expect((await openScoped({}, "--path", "link")).scope).toEqual({ folder: real, mode: "path" });
  });

  it("refuses --path for a missing folder, a file, or an empty value, before syncing, with a fixed text", async () => {
    await grant();
    await fs.writeFile(path.join(harness.project, "a-file"), "x");
    for (const value of ["missing-folder", "a-file", "", "bad\u001b[31mname"]) {
      const runTui = vi.fn(async () => undefined);
      const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
      const failure = await run({ runTui, isTerminal: () => true, listers: [lister] }, "tui", "--path", value).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe(PATH_NOT_A_DIRECTORY);
      expect(runTui).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
    }
  });

  it("refuses --global with --path, in either order, before the terminal check and any sync", async () => {
    await grant();
    for (const args of [["--global", "--path", "."], ["--path", ".", "--global"]]) {
      const runTui = vi.fn(async () => undefined);
      const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
      await expect(run({ runTui, isTerminal: () => false, listers: [lister] }, "tui", ...args)).rejects.toThrow(SCOPE_CONFLICT);
      expect(runTui).not.toHaveBeenCalled();
      expect(list).not.toHaveBeenCalled();
    }
  });

  it("reports --path without a value as a missing argument", async () => {
    await expect(run({ runTui: vi.fn(), isTerminal: () => true }, "tui", "--path")).rejects.toThrow("argument missing");
  });

  it("still syncs globally and hands the screen every entry, whatever the scope", async () => {
    await grant();
    const inside = await folder("inside");
    const { lister, list } = fakeLister([discovered(fakeId("in"), { projectPath: inside }), discovered(fakeId("out"), { projectPath: harness.project })]);
    for (const args of [[], ["--global"], ["--path", "inside"]]) {
      const props = await openScoped({ listers: [lister] }, ...args);
      Object.assign(props, await props.reload(false)); // The start-up sync, which the screen runs after its first draw.
      expect(props.entries.map((item) => item.nativeSessionId).sort()).toEqual([fakeId("in"), fakeId("out")].sort());
    }
    expect(list).toHaveBeenCalledTimes(3);
    const again = await (await openScoped({ listers: [lister] }, "--path", "inside")).reload(true);
    expect(again.entries).toHaveLength(2);
  });

  it("works on bare jarbas: the entry arguments run the same command", async () => {
    const sub = await folder("sub");
    for (const [words, scope] of [
      [["--global"], { folder: harness.project, mode: "global" }],
      [["--path", "sub"], { folder: sub, mode: "path" }],
      [["--catalog", "other.json", "--global"], { folder: harness.project, mode: "global" }],
    ] as const) {
      const routed = entryArgs([...words], true) ?? [];
      const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
      await run({ runTui, isTerminal: () => true }, ...routed);
      expect(runTui.mock.calls[0]?.[0].scope).toEqual(scope);
    }
  });

  it("is a tui option only: list and the other commands do not take it", async () => {
    await expect(run({}, "list", "--global")).rejects.toThrow("unknown option '--global'");
    await expect(run({}, "list", "--path", ".")).rejects.toThrow("unknown option '--path'");
    await expect(run({}, "sync", "--global")).rejects.toThrow("unknown option '--global'");
  });
});

describe("jarbas tui, version checks", () => {
  const PATHS = { "claude-code": CLAUDE, codex: "/opt/jarbas-test/bin/codex", opencode: "/opt/jarbas-test/bin/opencode" } as const;
  const listers = (found: readonly (keyof typeof PATHS)[] = ["claude-code", "codex", "opencode"]): SessionLister[] =>
    (Object.keys(PATHS) as (keyof typeof PATHS)[]).map((provider) => ({
      provider, detect: async () => (found.includes(provider) ? { cli: "found" as const, path: PATHS[provider] } : { cli: "not-found" as const }),
      list: async () => ({ sessions: [], skipped: 0 }),
    }));
  const VERSIONS: Record<string, string> = { [CLAUDE]: "2.1.150 (Claude Code)\n", [PATHS.codex]: "codex-cli 0.167.2\n", [PATHS.opencode]: "opencode v2.4.2\n" };

  /** A fake version spawn that records what it was asked to start and answers from `VERSIONS`. Nothing is started. */
  function fakeVersions() {
    const calls: { command: string; args: string[] }[] = [];
    const versionSpawn: VersionSpawn = (command, args) => {
      calls.push({ command, args });
      return scriptedOpencode(() => ({ stdout: VERSIONS[command] ?? "", code: 0 })).spawnProcess(command, args);
    };
    return { calls, versionSpawn };
  }

  /** Runs the screen's version checks once and returns what they reported. */
  async function runInventory(screen: TuiProps) {
    const updates: VersionUpdate[] = [];
    await screen.versions((update) => { updates.push(update); }, new AbortController().signal);
    const version = (provider: string): VersionUpdate | undefined => updates.find((update) => "provider" in update && update.provider === provider && "version" in update);
    return { updates, version };
  }

  async function probe(found: readonly (keyof typeof PATHS)[] = ["claude-code", "codex", "opencode"]) {
    const fake = fakeVersions();
    const screen = await openTui({ versionSpawn: fake.versionSpawn, listers: listers(found) });
    return { ...fake, screen, ...(await runInventory(screen)) };
  }

  it("passes the screen version checks that check the version of every found provider whose CLI is checked, through the injected spawn", async () => {
    await grant();
    const { calls, version, updates } = await probe();
    expect(calls.map((call) => call.command).sort()).toEqual(Object.values(PATHS).sort());
    expect(calls.every((call) => call.args.length === 1 && call.args[0] === "--version")).toBe(true);
    expect(version("claude-code")).toEqual({ provider: "claude-code", version: { state: "version", version: "2.1.150" } });
    expect(version("codex")).toEqual({ provider: "codex", version: { state: "version", version: "0.167.2" } });
    expect(version("opencode")).toEqual({ provider: "opencode", version: { state: "version", version: "2.4.2" } });
    expect(JSON.stringify(updates)).not.toContain("/opt/jarbas-test");
  });

  it("starts nothing for a provider that is not found", async () => {
    await grant();
    const { calls, version } = await probe(["codex"]);
    expect(calls.map((call) => call.command)).toEqual([PATHS.codex]);
    expect(version("claude-code")).toEqual({ provider: "claude-code", version: { state: "none" } });
  });

  it("starts nothing for a CLI that is not checked: before any save, and for the ones left unchecked; the feature is not needed", async () => {
    const none = await probe();
    expect(none.calls).toEqual([]);
    expect(none.version("codex")).toEqual({ provider: "codex", version: { state: "not-checked" } });

    await harness.enable(["codex"], []); // Only the CLI: the version check needs nothing else.
    const partial = await probe();
    expect(partial.calls.map((call) => call.command)).toEqual([PATHS.codex]);
    expect(partial.version("claude-code")).toEqual({ provider: "claude-code", version: { state: "not-checked" } });
    expect(partial.version("opencode")).toEqual({ provider: "opencode", version: { state: "not-checked" } });
  });

  it("reads the setup again every time the checks run, so an uncheck made since the start is honoured", async () => {
    await grant();
    const first = await probe(["codex"]);
    expect(first.calls).toHaveLength(1);
    await run({}, "config", "cli", "codex", "off");
    const again = await runInventory(first.screen);
    expect(first.calls).toHaveLength(1);
    expect(again.version("codex")).toEqual({ provider: "codex", version: { state: "not-checked" } });
  });
});

describe("jarbas tui, MCP servers read", () => {
  const CLAUDE_FILE = path.join("/", "fake", "claude-dir", ".claude.json");
  const CODEX_FILE = path.join("/", "fake", "codex-dir", "config.toml");
  const FILES: Record<string, FileRead> = {
    [CLAUDE_FILE]: { state: "text", text: JSON.stringify({ mcpServers: { files: { command: "MARKER-COMMAND" } } }) },
    [CODEX_FILE]: { state: "text", text: '[mcp_servers.docs]\nurl = "MARKER-URL"\n' },
  };

  /** Opens the screen with a fake file read over `FILES` and runs its MCP read once: what it asked to open, and the MCP update it reported. */
  async function inventory() {
    const read = vi.fn<ReadConfigFile>(async (file) => FILES[file] ?? { state: "missing" });
    const screen = await openTui({ readConfigFile: read, env: { CLAUDE_CONFIG_DIR: "/fake/claude-dir", CODEX_HOME: "/fake/codex-dir" }, listers: [] });
    const run = (): Promise<McpResult> => screen.mcp(new AbortController().signal);
    return { read, run, opened: (): string[] => read.mock.calls.map(([file]) => file).sort() };
  }

  const ALL = ["claude-code", "codex", "opencode"] as const;

  it("opens no file and reports `not-checked` while no CLI is allowed: before any save, with only the CLIs checked, and with only the feature checked", async () => {
    const { read, run } = await inventory();
    expect(await run()).toEqual({ state: "not-checked" });
    await harness.enable([...ALL], ["sync"]);
    expect(await run()).toEqual({ state: "not-checked" });
    for (const cli of ALL) await harness.run(["config", "cli", cli, "off"]);
    await harness.run(["config", "feature", "mcp", "on"]);
    expect(await run()).toEqual({ state: "not-checked" });
    expect(read).not.toHaveBeenCalled();
  });

  it("keeps the version checks away from the files: they open none, even with every CLI and Read MCP servers checked", async () => {
    await harness.enable([...ALL], ["sync", "mcp"]);
    const read = vi.fn<ReadConfigFile>(async () => ({ state: "missing" }));
    const screen = await openTui({ readConfigFile: read, listers: [], env: { CLAUDE_CONFIG_DIR: "/fake/claude-dir", CODEX_HOME: "/fake/codex-dir" } });
    await screen.versions(() => undefined, new AbortController().signal);
    expect(read).not.toHaveBeenCalled();
  });

  it("opens only the files of a CLI that is checked together with Read MCP servers, and keeps no value", async () => {
    await harness.enable(["claude-code", "codex"], ["mcp"]);
    const { run, opened } = await inventory();
    const update = await run();
    expect(opened()).toEqual([CLAUDE_FILE, CODEX_FILE]);
    expect(update).toEqual({ state: "read",
      "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "files", type: "stdio", disabled: false }] },
      codex: { state: "servers", servers: [{ provider: "codex", name: "docs", type: "http", disabled: false }] } });
    expect(JSON.stringify(update)).not.toContain("MARKER");
  });

  it("never opens the file of a CLI that is not checked, whichever it is: the other is reported as off", async () => {
    await harness.enable(["codex"], ["mcp"]);
    const { run, opened } = await inventory();
    expect(opened()).toEqual([]);
    expect(await run()).toMatchObject({ state: "read", "claude-code": { state: "off" }, codex: { state: "servers" } });
    expect(opened()).toEqual([CODEX_FILE]);
  });

  it("reads the setup again every time the screen opens, so an uncheck made since the start is honoured", async () => {
    await harness.enable(["claude-code", "codex"], ["mcp"]);
    const { read, run } = await inventory();
    await run();
    const opened = read.mock.calls.length;
    await harness.run(["config", "feature", "mcp", "off"]);
    expect(await run()).toEqual({ state: "not-checked" });
    expect(read).toHaveBeenCalledTimes(opened);
  });

  it("counts both files as unreadable when the read runs out of time, the file of a CLI that is not checked too (the area's failed value)", async () => {
    await harness.enable(["codex"], ["mcp"]);
    let asked: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { asked = resolve; });
    const read = vi.fn<ReadConfigFile>(() => { asked(); return new Promise<FileRead>(() => undefined); });
    const screen = await openTui({ readConfigFile: read, env: { CLAUDE_CONFIG_DIR: "/fake/claude-dir", CODEX_HOME: "/fake/codex-dir" }, listers: [] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const result = screen.mcp(new AbortController().signal);
    await started; // The setup was read (real file), and the read of the one allowed file is stuck.
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    expect(await result).toEqual({ state: "read", "claude-code": { state: "unreadable" }, codex: { state: "unreadable" } });
  });
});

describe("jarbas tui, Skills listing", () => {
  /** The fake folders: Claude Code's and Codex's moved by their variables, and `~/.agents/skills` in the harness's fake home. */
  const folders = (): Record<string, "dir" | "file"> => {
    const agents = path.join(harness.home, ".agents", "skills");
    return {
      "/fake/claude-dir/skills": "dir", "/fake/claude-dir/skills/review": "dir", "/fake/claude-dir/skills/review/SKILL.md": "file",
      [agents]: "dir", [`${agents}/lint`]: "dir", [`${agents}/lint/SKILL.md`]: "file",
      "/fake/codex-dir/skills": "dir", "/fake/codex-dir/skills/.system": "dir", "/fake/codex-dir/skills/.system/imagegen": "dir", "/fake/codex-dir/skills/.system/imagegen/SKILL.md": "file",
    };
  };

  /** Opens the screen with a fake file access over `folders()` and runs its skills listing once: what it was asked to list, and the update it reported. */
  async function inventory() {
    const listed: string[] = [];
    const tree = folders();
    const skillFiles: SkillFiles = {
      async list(dir) {
        listed.push(dir);
        if (tree[dir] !== "dir") return { state: "missing" };
        return { state: "names", names: Object.keys(tree).filter((key) => key.startsWith(`${dir}/`) && !key.slice(dir.length + 1).includes("/")).map((key) => key.slice(dir.length + 1)) };
      },
      async kind(target) { return tree[target] ?? "missing"; },
    };
    const screen = await openTui({ skillFiles, env: { CLAUDE_CONFIG_DIR: "/fake/claude-dir", CODEX_HOME: "/fake/codex-dir" }, listers: [] });
    const run = (): Promise<SkillsResult> => screen.skills(new AbortController().signal);
    return { run, screen, listed };
  }

  const ALL = ["claude-code", "codex", "opencode"] as const;

  it("lists nothing and reports `not-checked` while no CLI is allowed: before any save, with only the CLIs checked, and with only the feature checked", async () => {
    const { run, listed } = await inventory();
    expect(await run()).toEqual({ state: "not-checked" });
    await harness.enable([...ALL], ["sync", "mcp"]);
    expect(await run()).toEqual({ state: "not-checked" });
    for (const cli of ALL) await harness.run(["config", "cli", cli, "off"]);
    await harness.run(["config", "feature", "skills", "on"]);
    expect(await run()).toEqual({ state: "not-checked" });
    expect(listed).toEqual([]);
  });

  it("lists only the folders of a CLI that is checked together with Read skills, reports the CLI that is not as off, and keeps nothing but names and sources", async () => {
    await harness.enable(["codex"], ["skills"]);
    const { run, listed } = await inventory();
    expect(await run()).toEqual({ state: "read", "claude-code": { state: "off" }, codex: { state: "read", unreadable: false, skills: [
      { provider: "codex", name: "lint", source: "own" }, { provider: "codex", name: "imagegen", source: "built-in" },
    ] } });
    expect(new Set(listed)).toEqual(new Set([path.join(harness.home, ".agents", "skills"), "/fake/codex-dir/skills", "/fake/codex-dir/skills/.system"]));
  });

  it("reads the setup again every time the area opens, so an uncheck made since the start is honoured", async () => {
    await harness.enable(["claude-code", "codex"], ["skills"]);
    const { run, listed } = await inventory();
    expect(await run()).toMatchObject({ state: "read", "claude-code": { state: "read" } });
    const before = listed.length;
    await harness.run(["config", "feature", "skills", "off"]);
    expect(await run()).toEqual({ state: "not-checked" });
    expect(listed).toHaveLength(before);
  });

  it("marks only the CLI that is checked as unreadable when the listing runs out of time: the other stays off (the area's failed value)", async () => {
    await harness.enable(["codex"], ["skills"]);
    let asked: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { asked = resolve; });
    const skillFiles: SkillFiles = { list: () => { asked(); return new Promise(() => undefined); }, kind: async () => "missing" };
    const screen = await openTui({ skillFiles, env: { CLAUDE_CONFIG_DIR: "/fake/claude-dir", CODEX_HOME: "/fake/codex-dir" }, listers: [] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const result = screen.skills(new AbortController().signal);
    await started;
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    expect(await result).toEqual({ state: "read", "claude-code": { state: "off" }, codex: { state: "read", skills: [], unreadable: true } });
  });

  it("is not started by the version checks, and the version checks list no folder", async () => {
    await harness.enable([...ALL], ["sync", "mcp", "skills"]);
    const { screen, listed } = await inventory();
    await screen.versions(() => undefined, new AbortController().signal);
    expect(listed).toEqual([]);
  });
});
