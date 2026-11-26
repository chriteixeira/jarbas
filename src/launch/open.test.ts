import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { entry } from "../../test/tui-fixtures.js";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { REFUSALS } from "./command.js";
import type { ResumeCommand } from "./command.js";
import { createOpener, describeOutcome, OPEN_TEXTS } from "./open.js";
import type { Handoff, LauncherDeps } from "./open.js";
import type { ChildOutcome } from "./spawn.js";

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";

function lister(provider: SessionLister["provider"], detection: CliDetection | (() => Promise<CliDetection>)): SessionLister {
  const detect = typeof detection === "function" ? detection : async () => detection;
  return { provider, detect, list: async () => { throw new Error("open never lists"); } };
}

interface Setup {
  spawn: ReturnType<typeof vi.fn<(command: ResumeCommand) => ChildOutcome>>;
  handoff: ReturnType<typeof vi.fn<Handoff>>;
  signals: EventEmitter;
  open: (item: CatalogEntry) => Promise<string>;
}

function setup(overrides: Partial<LauncherDeps> = {}, outcome: ChildOutcome = { status: 0, signal: null, failed: false }): Setup {
  const signals = new EventEmitter();
  const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => outcome);
  const handoff = vi.fn<Handoff>(async (run) => { await run(); });
  const opener = createOpener({
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX })],
    spawn, isDirectory: async () => true, signals, settleMs: 0, detectTimeoutMs: 50, ...overrides,
  });
  return { spawn, handoff, signals, open: (item) => opener(item, handoff) };
}

describe("createOpener", () => {
  it("hands the terminal over and runs claude --resume <id> in the project directory", async () => {
    const { spawn, handoff, open } = setup();
    const line = await open(entry({ provider: "claude-code", nativeSessionId: "abc", projectPath: "/work/shop" }));
    expect(handoff).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/shop" });
    expect(line).toBe("claude exited with code 0.");
  });

  it("runs codex resume <id> for a Codex session", async () => {
    const { spawn, open } = setup({}, { status: 2, signal: null, failed: false });
    const line = await open(entry({ provider: "codex", nativeSessionId: "019a" }));
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: CODEX, args: ["resume", "019a"], cwd: "/work/app" });
    expect(line).toBe("codex exited with code 2.");
  });

  it("starts the child only inside the handoff", async () => {
    const order: string[] = [];
    const spawn = vi.fn((): ChildOutcome => { order.push("spawn"); return { status: 0, signal: null, failed: false }; });
    const opener = createOpener({ listers: [lister("claude-code", { cli: "found", path: CLAUDE })], spawn, isDirectory: async () => true, signals: new EventEmitter(), settleMs: 0 });
    await opener(entry(), async (run) => { order.push("suspend"); await run(); order.push("resume"); });
    expect(order).toEqual(["suspend", "spawn", "resume"]);
  });

  it("keeps a no-op SIGINT handler while the child runs and removes it afterwards", async () => {
    const signals = new EventEmitter();
    let during = -1;
    const spawn = vi.fn((): ChildOutcome => {
      during = signals.listenerCount("SIGINT");
      signals.emit("SIGINT");
      return { status: 130, signal: null, failed: false };
    });
    const { open } = setup({ spawn, signals, settleMs: 5 });
    expect(await open(entry())).toBe("claude exited with code 130.");
    expect(during).toBe(1);
    expect(signals.listenerCount("SIGINT")).toBe(0);
  });

  it("keeps a no-op SIGQUIT handler while the child runs and removes it afterwards", async () => {
    const signals = new EventEmitter();
    let during = -1;
    const spawn = vi.fn((): ChildOutcome => {
      during = signals.listenerCount("SIGQUIT");
      signals.emit("SIGQUIT");
      return { status: 131, signal: null, failed: false };
    });
    const { open } = setup({ spawn, signals, settleMs: 5 });
    expect(await open(entry())).toBe("claude exited with code 131.");
    expect(during).toBe(1);
    expect(signals.listenerCount("SIGQUIT")).toBe(0);
  });

  it("removes the SIGINT and SIGQUIT handlers when the spawn throws, and reports a start failure without its text", async () => {
    const signals = new EventEmitter();
    const spawn = vi.fn((): ChildOutcome => { throw new Error(`cannot run ${CLAUDE}`); });
    const { open } = setup({ spawn, signals });
    const line = await open(entry());
    expect(line).toBe("claude could not be started.");
    expect(signals.listenerCount("SIGINT")).toBe(0);
    expect(signals.listenerCount("SIGQUIT")).toBe(0);
  });

  it("refuses a session marked missing without detecting or spawning", async () => {
    const detect = vi.fn(async (): Promise<CliDetection> => ({ cli: "found", path: CLAUDE }));
    const { spawn, handoff, open } = setup({ listers: [lister("claude-code", detect)] });
    expect(await open(entry({ missing: true }))).toBe(REFUSALS.missing);
    expect(detect).not.toHaveBeenCalled();
    expect(handoff).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each<[string, SessionLister[]]>([
    ["is not found", [lister("claude-code", { cli: "not-found" })]],
    ["is found without a path", [lister("claude-code", { cli: "found" })]],
    ["is found at a relative path", [lister("claude-code", { cli: "found", path: "bin/claude" })]],
    ["has no lister", [lister("codex", { cli: "found", path: CODEX })]],
    ["detection throws", [lister("claude-code", async () => { throw new Error(`stat ${CLAUDE} failed`); })]],
    ["detection never answers", [lister("claude-code", () => new Promise<CliDetection>(() => undefined))]],
  ])("refuses when the CLI %s, without handing the terminal over", async (_label, listers) => {
    const { spawn, handoff, open } = setup({ listers });
    expect(await open(entry())).toBe(OPEN_TEXTS.notFound("claude"));
    expect(handoff).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("refuses when the project directory is missing or not a directory", async () => {
    const isDirectory = vi.fn(async () => false);
    const { spawn, handoff, open } = setup({ isDirectory });
    expect(await open(entry({ projectPath: "/work/gone" }))).toBe(OPEN_TEXTS.noDirectory);
    expect(isDirectory).toHaveBeenCalledWith("/work/gone");
    expect(handoff).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("checks the real file system by default", async () => {
    const { spawn, open } = setup({ isDirectory: undefined });
    expect(await open(entry({ projectPath: "/nonexistent-mirante-test-dir" }))).toBe(OPEN_TEXTS.noDirectory);
    expect(await open(entry({ projectPath: import.meta.filename }))).toBe(OPEN_TEXTS.noDirectory);
    expect(await open(entry({ projectPath: import.meta.dirname }))).toBe("claude exited with code 0.");
    expect(spawn).toHaveBeenCalledOnce();
  });

  it("refuses a session ID that would read as an option", async () => {
    const { spawn, handoff, open } = setup();
    expect(await open(entry({ nativeSessionId: "--dangerously-skip-permissions" }))).toBe(REFUSALS.invalidId);
    expect(handoff).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("reports a failed handoff with a fixed text", async () => {
    const { spawn, handoff, open } = setup();
    handoff.mockRejectedValueOnce(new Error("The terminal is already suspended."));
    expect(await open(entry())).toBe(OPEN_TEXTS.handoffFailed);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("never puts the path, the session ID, or the project into a status line", async () => {
    const item = entry({ nativeSessionId: "secret-session", projectPath: "/work/private-project" });
    const lines = [
      await setup().open(item),
      await setup({}, { status: null, signal: "SIGKILL", failed: false }).open(item),
      await setup({ isDirectory: async () => false }).open(item),
      await setup({ listers: [] }).open(item),
      await setup({ spawn: () => { throw new Error(`${CLAUDE} secret-session`); } }).open(item),
    ];
    for (const line of lines) {
      expect(line).not.toContain("secret-session");
      expect(line).not.toContain("private-project");
      expect(line).not.toContain("/opt/");
    }
  });
});

describe("describeOutcome", () => {
  it("shows the exit code", () => {
    expect(describeOutcome("claude", { status: 0, signal: null, failed: false })).toBe("claude exited with code 0.");
  });

  it("shows the signal when the child was killed", () => {
    expect(describeOutcome("codex", { status: null, signal: "SIGINT", failed: false })).toBe("codex ended by signal SIGINT.");
  });

  it("says the program could not be started", () => {
    expect(describeOutcome("codex", { status: null, signal: null, failed: true })).toBe("codex could not be started.");
  });
});
