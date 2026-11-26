import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, discovered, fakeLister } from "../../test/cli-harness.js";
import type { ResumeCommand } from "../launch/command.js";
import type { ChildOutcome } from "../launch/spawn.js";
import type { SessionLister } from "../providers/types.js";
import type { TuiProps } from "../tui/app.js";
import { NOT_A_TERMINAL, TUI_HINT } from "./tui.js";

const harness = new CliHarness();
beforeEach(async () => {
  await harness.setup();
  harness.stdout = "";
  harness.stderr = "";
});
afterEach(() => harness.teardown());

const CLAUDE = "/opt/mirante-test/bin/claude";

async function run(deps: Parameters<CliHarness["program"]>[0], ...args: string[]): Promise<void> {
  await harness.program(deps).parseAsync(["node", "mirante", ...args]);
}

/** Runs `mirante tui` with a fake screen and returns the props the screen received. */
async function openTui(deps: Parameters<CliHarness["program"]>[0] = {}, ...args: string[]): Promise<TuiProps> {
  const runTui = vi.fn<(props: TuiProps) => Promise<void>>(async () => undefined);
  await run({ runTui, isTerminal: () => true, ...deps }, ...args, "tui");
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return props;
}

const grant = (): Promise<void> => run({}, "config", "consent", "grant");

describe("mirante tui", () => {
  it("refuses to start without an interactive terminal, before syncing", async () => {
    await grant();
    const runTui = vi.fn(async () => undefined);
    const { lister, list } = fakeLister([discovered("s1")]);
    await expect(run({ runTui, listers: [lister], isInteractive: () => true }, "tui")).rejects.toThrow(NOT_A_TERMINAL);
    expect(runTui).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("passes every catalog entry, archived ones included, to the screen", async () => {
    await run({}, "add", "--provider", "codex", "--session-id", "s-1", "--project", ".", "--title", "First");
    await run({}, "add", "--provider", "claude-code", "--session-id", "s-2", "--project", ".", "--title", "Second");
    const id = /^(\S+) \[claude-code\]/m.exec(harness.stdout)?.[1] ?? "";
    await run({}, "archive", id);

    const props = await openTui();
    expect(props.entries.map((entry) => entry.title).sort()).toEqual(["First", "Second"]);
  });

  it("reads the catalog named by --catalog before the command", async () => {
    await run({}, "--catalog", "other.json", "add", "--provider", "codex", "--session-id", "s-1", "--project", ".", "--title", "Elsewhere");
    expect((await openTui({}, "--catalog", "other.json")).entries.map((entry) => entry.title)).toEqual(["Elsewhere"]);
    expect((await openTui()).entries).toEqual([]);
  });

  it("passes the injected home to the screen, for the Details box", async () => {
    expect((await openTui()).home).toBe(harness.home);
  });

  it("puts the TUI hint on the status line, not on stderr, when there is no consent", async () => {
    const props = await openTui();
    expect(props.notices).toEqual([TUI_HINT]);
    expect(TUI_HINT).not.toContain("--no-sync");
    expect(TUI_HINT.length).toBeLessThanOrEqual(79);
    expect(harness.stderr).toBe("");
    expect(harness.stdout).toBe("");
  });

  it("syncs first, like list, and passes sync problems as notices instead of writing them", async () => {
    await grant();
    const list = vi.fn(async () => { throw Object.assign(new Error("secret prompt text"), { code: "E_LISTING" }); });
    const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found" }), list };
    const props = await openTui({ listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    expect(props.notices).toEqual(["sync skipped, claude-code listing failed (Error, code E_LISTING)"]);
    expect(harness.stderr).toBe("");
  });

  it("syncs again and reads the catalog again on reload", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered("s1", { nativeTitle: "Found later", projectPath: harness.project })]);
    const props = await openTui({ listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    const again = await props.reload();
    expect(list).toHaveBeenCalledTimes(2);
    expect(again.notices).toEqual([]);
    expect(again.entries.map((entry) => entry.native?.title)).toEqual(["Found later"]);
    expect(harness.stderr).toBe("");
  });

  it("opens with the injected launch spawn and the path that the lister detected", async () => {
    const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
    const lister: SessionLister = { provider: "claude-code", detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };
    await run({}, "add", "--provider", "claude-code", "--session-id", "native-7", "--project", ".", "--title", "Open me");
    const props = await openTui({ listers: [lister], launchSpawn: spawn });
    const entry = props.entries[0];
    if (!entry) throw new Error("no entry");
    const line = await props.open(entry, async (handOver) => { await handOver(); });
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "native-7"], cwd: harness.project });
    expect(line).toBe("claude exited with code 0.");
  });

  it("refuses to open when no lister finds the CLI", async () => {
    const spawn = vi.fn((): ChildOutcome => ({ status: 0, signal: null, failed: false }));
    await run({}, "add", "--provider", "codex", "--session-id", "t-1", "--project", ".", "--title", "Codex one");
    const props = await openTui({ listers: [], launchSpawn: spawn });
    const entry = props.entries[0];
    if (!entry) throw new Error("no entry");
    expect(await props.open(entry, async (handOver) => { await handOver(); })).toBe("Cannot open: codex was not found on PATH.");
    expect(spawn).not.toHaveBeenCalled();
    expect(path.isAbsolute(entry.projectPath)).toBe(true);
  });
});
