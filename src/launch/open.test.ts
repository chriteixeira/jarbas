import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { scriptedOpencode } from "../../test/fake-opencode.js";
import type { Reply } from "../../test/fake-opencode.js";
import { entry } from "../../test/tui-fixtures.js";
import type { CatalogEntry } from "../catalog/catalog.js";
import { createOpencodeLister } from "../providers/opencode/lister.js";
import { ProviderUnsupportedError } from "../providers/types.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { REFUSALS } from "./command.js";
import type { ResumeCommand } from "./command.js";
import { createOpener, createPreparer, describeOutcome, detectWithTimeout, existsWithTimeout, exitCodeFor, isLaunchRequest, OPEN_TEXTS, runGuarded } from "./open.js";
import type { Handoff, LauncherDeps } from "./open.js";
import type { ChildOutcome } from "./spawn.js";

const CLAUDE = "/opt/mirante-test/bin/claude";
const CODEX = "/opt/mirante-test/bin/codex";
const OPENCODE = "/opt/mirante-test/bin/opencode";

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
    listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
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

  it("runs opencode --session <id> --standalone for an OpenCode session", async () => {
    const { spawn, open } = setup();
    const line = await open(entry({ provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" }));
    expect(spawn).toHaveBeenCalledExactlyOnceWith({ command: OPENCODE, args: ["--session", "ses_abc", "--standalone"], cwd: "/work/shop" });
    expect(line).toBe("opencode exited with code 0.");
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

describe("createPreparer", () => {
  function prepareWith(overrides: Partial<LauncherDeps> = {}) {
    const spawn = vi.fn<(command: ResumeCommand) => ChildOutcome>(() => ({ status: 0, signal: null, failed: false }));
    const signals = new EventEmitter();
    const prepare = createPreparer({
      listers: [lister("claude-code", { cli: "found", path: CLAUDE }), lister("codex", { cli: "found", path: CODEX }), lister("opencode", { cli: "found", path: OPENCODE })],
      spawn, isDirectory: async () => true, signals, settleMs: 0, detectTimeoutMs: 50, ...overrides,
    });
    return { spawn, signals, prepare };
  }

  it("returns the command and the program name, and starts nothing", async () => {
    const { spawn, signals, prepare } = prepareWith();
    expect(await prepare(entry({ provider: "claude-code", nativeSessionId: "abc", projectPath: "/work/shop" })))
      .toEqual({ command: { command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/shop" }, program: "claude" });
    expect(await prepare(entry({ provider: "codex", nativeSessionId: "019a" })))
      .toEqual({ command: { command: CODEX, args: ["resume", "019a"], cwd: "/work/app" }, program: "codex" });
    expect(await prepare(entry({ provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" })))
      .toEqual({ command: { command: OPENCODE, args: ["--session", "ses_abc", "--standalone"], cwd: "/work/shop" }, program: "opencode" });
    expect(spawn).not.toHaveBeenCalled();
    expect(signals.listenerCount("SIGINT")).toBe(0);
  });

  it("refuses with the same fixed texts as the opener, and never starts anything", async () => {
    const detect = vi.fn(async (): Promise<CliDetection> => ({ cli: "found", path: CLAUDE }));
    const { spawn, prepare } = prepareWith({ listers: [lister("claude-code", detect)] });
    expect(await prepare(entry({ missing: true }))).toEqual({ refusal: REFUSALS.missing });
    expect(detect).not.toHaveBeenCalled();
    expect(await prepare(entry({ nativeSessionId: "-x" }))).toEqual({ refusal: REFUSALS.invalidId });
    expect(spawn).not.toHaveBeenCalled();
    expect(await prepareWith({ listers: [] }).prepare(entry())).toEqual({ refusal: OPEN_TEXTS.notFound("claude") });
    expect(await prepareWith({ isDirectory: async () => false }).prepare(entry())).toEqual({ refusal: OPEN_TEXTS.noDirectory });
  });

  it("keeps the path and the session ID out of every refusal", async () => {
    const item = entry({ nativeSessionId: "-secret-session", projectPath: "/work/private-project" });
    for (const prepared of [await prepareWith().prepare(item), await prepareWith({ listers: [] }).prepare(item), await prepareWith({ isDirectory: async () => false }).prepare(item)]) {
      const text = JSON.stringify(prepared);
      if ("refusal" in prepared) {
        expect(text).not.toContain("secret-session");
        expect(text).not.toContain("private-project");
        expect(text).not.toContain("/opt/");
      }
    }
  });
});

describe("runGuarded", () => {
  it("runs the command with the no-op signal handlers in place and removes them afterwards", async () => {
    const signals = new EventEmitter();
    let during = -1;
    const spawn = vi.fn((): ChildOutcome => { during = signals.listenerCount("SIGINT") + signals.listenerCount("SIGQUIT"); return { status: 5, signal: null, failed: false }; });
    const command = { command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/app" };
    expect(await runGuarded(command, { listers: [], spawn, signals, settleMs: 0 })).toEqual({ status: 5, signal: null, failed: false });
    expect(spawn).toHaveBeenCalledExactlyOnceWith(command);
    expect(during).toBe(2);
    expect(signals.listenerCount("SIGINT") + signals.listenerCount("SIGQUIT")).toBe(0);
  });

  it("reports a spawn that throws as a start failure, and removes the handlers", async () => {
    const signals = new EventEmitter();
    const spawn = (): ChildOutcome => { throw new Error(`cannot run ${CLAUDE}`); };
    expect(await runGuarded({ command: CLAUDE, args: [], cwd: "/work" }, { listers: [], spawn, signals, settleMs: 0 })).toEqual({ status: null, signal: null, failed: true });
    expect(signals.listenerCount("SIGINT")).toBe(0);
  });
});

describe("exitCodeFor", () => {
  it.each<[ChildOutcome, number]>([
    [{ status: 0, signal: null, failed: false }, 0],
    [{ status: 2, signal: null, failed: false }, 2],
    [{ status: 130, signal: null, failed: false }, 130],
    [{ status: null, signal: "SIGINT", failed: false }, 130],
    [{ status: null, signal: "SIGTERM", failed: false }, 143],
    [{ status: null, signal: "SIGKILL", failed: false }, 137],
    [{ status: null, signal: "SIGHUP", failed: false }, 129],
    [{ status: null, signal: null, failed: true }, 1],
    [{ status: null, signal: null, failed: false }, 1],
  ])("maps %j to %i", (outcome, code) => {
    expect(exitCodeFor(outcome)).toBe(code);
  });
});

describe("isLaunchRequest", () => {
  const good = { command: { command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/app" }, program: "claude" };

  it("accepts what the preparer returns", () => {
    expect(isLaunchRequest(good)).toBe(true);
  });

  it.each([
    ["undefined", undefined],
    ["a string", "claude"],
    ["no program", { command: good.command }],
    ["a program that is not text", { ...good, program: 1 }],
    ["a command that is not an object", { ...good, command: CLAUDE }],
    ["no cwd", { ...good, command: { command: CLAUDE, args: [] } }],
    ["arguments that are not an array", { ...good, command: { ...good.command, args: "--resume" } }],
    ["an argument that is not text", { ...good, command: { ...good.command, args: ["--resume", 1] } }],
    ["a refusal", { refusal: "no" }],
  ])("refuses %s", (_label, value) => {
    expect(isLaunchRequest(value)).toBe(false);
  });
});

describe("detectWithTimeout", () => {
  it("returns what the detection returns when it is in time", async () => {
    expect(await detectWithTimeout(async () => ({ cli: "found", path: CLAUDE }), 50)).toEqual({ cli: "found", path: CLAUDE });
  });

  it("counts a throw as not found", async () => {
    expect(await detectWithTimeout(async () => { throw new Error(`no ${CLAUDE}`); }, 50)).toEqual({ cli: "not-found" });
    expect(await detectWithTimeout(() => { throw new Error("sync"); }, 50)).toEqual({ cli: "not-found" });
  });

  it("counts a detection that takes longer than the timeout as not found", async () => {
    expect(await detectWithTimeout(() => new Promise<CliDetection>(() => undefined), 10)).toEqual({ cli: "not-found" });
  });
});

describe("the session existence check", () => {
  type Exists = NonNullable<SessionLister["exists"]>;
  const withExists = (exists: Exists | undefined, provider: SessionLister["provider"] = "claude-code"): SessionLister[] => [
    { ...lister(provider, { cli: "found", path: provider === "codex" ? CODEX : CLAUDE }), ...(exists ? { exists } : {}) },
  ];
  const item = entry({ provider: "claude-code", nativeSessionId: "abc", projectPath: "/work/shop" });
  const OPEN = { command: { command: CLAUDE, args: ["--resume", "abc"], cwd: "/work/shop" }, program: "claude" };

  it("asks the provider with the session ID and the project directory, and goes on when it exists", async () => {
    const exists = vi.fn<Exists>(async () => true);
    const { spawn, open } = setup({ listers: withExists(exists) });
    expect(await open(item)).toBe("claude exited with code 0.");
    expect(exists).toHaveBeenCalledExactlyOnceWith("abc", "/work/shop");
    expect(spawn).toHaveBeenCalledOnce();
  });

  it("refuses with the fixed text, before the handoff, when the provider says the session is gone", async () => {
    const { spawn, handoff, open } = setup({ listers: withExists(async () => false) });
    expect(await open(item)).toBe(OPEN_TEXTS.sessionGone["claude-code"]);
    expect(handoff).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("gives the same refusal through the preparer, which the here-and-quit, tmux, and iTerm2 targets use", async () => {
    expect(await createPreparer({ listers: withExists(async () => false), spawn: vi.fn(), isDirectory: async () => true, detectTimeoutMs: 50 })(item))
      .toEqual({ refusal: OPEN_TEXTS.sessionGone["claude-code"] });
    expect(await createPreparer({ listers: withExists(async () => true), spawn: vi.fn(), isDirectory: async () => true, detectTimeoutMs: 50 })(item)).toEqual(OPEN);
  });

  it("uses a fixed text without an ID or a path", () => {
    expect(OPEN_TEXTS.sessionGone["claude-code"]).toBe("Cannot open: this session no longer exists in Claude Code.");
    expect(OPEN_TEXTS.sessionGone.opencode).toBe("Cannot open: this session no longer exists in OpenCode.");
    for (const text of Object.values(OPEN_TEXTS.sessionGone)) expect(text).not.toMatch(/[/~\\]/);
  });

  it("does not block the open when the check throws", async () => {
    const { spawn, open } = setup({ listers: withExists(async () => { throw new Error("sdk exploded abc /work/shop"); }) });
    expect(await open(item)).toBe("claude exited with code 0.");
    expect(spawn).toHaveBeenCalledOnce();
  });

  it("does not block the open when the check throws before it returns a promise", async () => {
    const { spawn, open } = setup({ listers: withExists(() => { throw new Error("sync"); }) });
    expect(await open(item)).toBe("claude exited with code 0.");
    expect(spawn).toHaveBeenCalledOnce();
  });

  it("does not block the open when the check never answers, after the bounded wait", async () => {
    const { spawn, open } = setup({ listers: withExists(() => new Promise<boolean>(() => undefined)), existsTimeoutMs: 20 });
    const started = Date.now();
    expect(await open(item)).toBe("claude exited with code 0.");
    expect(Date.now() - started).toBeLessThan(1500);
    expect(spawn).toHaveBeenCalledOnce();
  });

  it("is never asked by a provider that does not implement it, such as Codex", async () => {
    const { spawn, open } = setup({ listers: withExists(undefined, "codex") });
    expect(await open(entry({ provider: "codex", nativeSessionId: "019a" }))).toBe("codex exited with code 0.");
    expect(spawn).toHaveBeenCalledOnce();
  });

  describe("for an OpenCode session", () => {
    const session = entry({ provider: "opencode", nativeSessionId: "ses_abc", projectPath: "/work/shop" });
    const listers = (exists: Exists): SessionLister[] => [{ ...lister("opencode", { cli: "found", path: OPENCODE }), exists }];

    it("refuses with the fixed OpenCode text, before the handoff, only when OpenCode says the session is gone", async () => {
      const exists = vi.fn<Exists>(async () => false);
      const { spawn, handoff, open } = setup({ listers: listers(exists) });
      expect(await open(session)).toBe("Cannot open: this session no longer exists in OpenCode.");
      expect(exists).toHaveBeenCalledExactlyOnceWith("ses_abc", "/work/shop");
      expect(handoff).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    });

    it("gives the same refusal through the preparer used by the here-and-quit, tmux, and iTerm2 targets", async () => {
      const prepare = createPreparer({ listers: listers(async () => false), spawn: vi.fn(), isDirectory: async () => true, detectTimeoutMs: 50 });
      expect(await prepare(session)).toEqual({ refusal: OPEN_TEXTS.sessionGone.opencode });
    });

    it.each([
      ["a throw (unknown)", async (): Promise<boolean> => { throw new Error("opencode said ses_abc /work/shop"); }],
      ["a true", async () => true],
    ])("goes on to open after %s", async (_name, exists) => {
      const { spawn, open } = setup({ listers: listers(exists) });
      expect(await open(session)).toBe("opencode exited with code 0.");
      expect(spawn).toHaveBeenCalledOnce();
    });

    it("goes on to open when the check never answers, after the bounded wait", async () => {
      const { spawn, open } = setup({ listers: listers(() => new Promise<boolean>(() => undefined)), existsTimeoutMs: 20 });
      expect(await open(session)).toBe("opencode exited with code 0.");
      expect(spawn).toHaveBeenCalledOnce();
    });

    it("keeps the ID and the path out of the refusal", () => {
      expect(OPEN_TEXTS.sessionGone.opencode).not.toMatch(/ses_|[/~\\]/);
    });

    describe("when the provider says its program is not usable (ProviderUnsupportedError)", () => {
      const unusable = async (): Promise<boolean> => { throw new ProviderUnsupportedError("OpenCode 2.0 or newer is needed"); };

      it("refuses with the fixed text, before the handoff, and never starts the launch", async () => {
        const { spawn, handoff, open } = setup({ listers: listers(unusable) });
        expect(await open(session)).toBe("Cannot open: OpenCode 2.0 or newer is needed.");
        expect(handoff).not.toHaveBeenCalled();
        expect(spawn).not.toHaveBeenCalled();
      });

      it("gives the same refusal through the preparer used by the here-and-quit, tmux, and iTerm2 targets", async () => {
        const prepare = createPreparer({ listers: listers(unusable), spawn: vi.fn(), isDirectory: async () => true, detectTimeoutMs: 50 });
        expect(await prepare(session)).toEqual({ refusal: OPEN_TEXTS.unsupported.opencode });
      });

      it("uses a text of at most 78 characters, with no ID, no path, and no provider text", () => {
        for (const text of Object.values(OPEN_TEXTS.unsupported)) {
          expect(text.length).toBeLessThanOrEqual(78);
          expect(text).not.toMatch(/ses_|[/~\\]/);
        }
        expect(OPEN_TEXTS.unsupported.opencode).toBe("Cannot open: OpenCode 2.0 or newer is needed.");
      });

      it("does not let a message from the error reach the status line", async () => {
        const leaky = async (): Promise<boolean> => { throw new ProviderUnsupportedError("SECRET /Users/x ses_abc"); };
        expect(await setup({ listers: listers(leaky) }).open(session)).toBe(OPEN_TEXTS.unsupported.opencode);
      });

      it("is still only unknown for any other throw, which goes on to open", async () => {
        const { spawn, open } = setup({ listers: listers(async () => { throw new Error("spawn failed"); }) });
        expect(await open(session)).toBe("opencode exited with code 0.");
        expect(spawn).toHaveBeenCalledOnce();
      });
    });

    describe("with the real OpenCode lister over a scripted opencode", () => {
      const CLI = { env: { PATH: "/opt/mirante-test/bin" }, isExecutable: async (file: string) => file === OPENCODE };
      const open = (reply: (args: string[]) => Reply) => {
        const fake = scriptedOpencode(reply);
        const lister = createOpencodeLister({ cli: CLI, spawnProcess: fake.spawnProcess, graceMs: 5, existsBudgetMs: 400 });
        return { fake, ...setup({ listers: [lister] }) };
      };

      it("refuses a version 1 on PATH and never starts the launch or sends --session or api", async () => {
        const { fake, spawn, handoff, open: run } = open(() => ({ stdout: "1.19.6\n" }));
        expect(await run(session)).toBe("Cannot open: OpenCode 2.0 or newer is needed.");
        expect(fake.calls).toEqual([{ command: OPENCODE, args: ["--version"] }]);
        expect(spawn).not.toHaveBeenCalled();
        expect(handoff).not.toHaveBeenCalled();
      });

      it.each([
        ["unreadable version output", { stdout: "welcome to opencode" }],
        ["a version check that exits with an error", { stdout: "", code: 1 }],
        ["the placeholder script", { stdout: "postinstall script was not run", code: 1 }],
      ] as [string, Reply][])("refuses %s", async (_name, version) => {
        const { spawn, open: run } = open(() => version);
        expect(await run(session)).toBe("Cannot open: OpenCode 2.0 or newer is needed.");
        expect(spawn).not.toHaveBeenCalled();
      });

      it("goes on to open when the version check times out or the program cannot start", async () => {
        for (const reply of [{ hang: true }, { error: Object.assign(new Error("x"), { code: "ENOEXEC" }) }] as Reply[]) {
          const { spawn, open: run } = open(() => reply);
          expect(await run(session)).toBe("opencode exited with code 0.");
          expect(spawn).toHaveBeenCalledOnce();
        }
      });

      it("opens a version 2 session that exists, and refuses one that is gone", async () => {
        const found = open((args) => (args[0] === "--version" ? { stdout: "opencode v2.4.2\n" } : { stdout: JSON.stringify({ data: { id: "ses_abc" } }) }));
        expect(await found.open(session)).toBe("opencode exited with code 0.");
        const gone = open((args) => (args[0] === "--version" ? { stdout: "opencode v2.4.2\n" } : { stdout: JSON.stringify({ _tag: "SessionNotFoundError" }), code: 1 }));
        expect(await gone.open(session)).toBe(OPEN_TEXTS.sessionGone.opencode);
        expect(gone.spawn).not.toHaveBeenCalled();
      });
    });
  });

  it("is not asked when an earlier check already refuses", async () => {
    const exists = vi.fn<Exists>(async () => false);
    expect(await setup({ listers: withExists(exists) }).open(entry({ missing: true }))).toBe(REFUSALS.missing);
    expect(await setup({ listers: withExists(exists), isDirectory: async () => false }).open(item)).toBe(OPEN_TEXTS.noDirectory);
    expect(await setup({ listers: withExists(exists) }).open(entry({ nativeSessionId: "-x" }))).toBe(REFUSALS.invalidId);
    expect(await setup({ listers: [{ ...lister("claude-code", { cli: "not-found" }), exists }] }).open(item)).toBe(OPEN_TEXTS.notFound("claude"));
    expect(exists).not.toHaveBeenCalled();
  });

  it("keeps the ID and the path out of the refusal", async () => {
    const line = await setup({ listers: withExists(async () => false) }).open(entry({ nativeSessionId: "secret-session", projectPath: "/work/private-project" }));
    expect(line).not.toContain("secret-session");
    expect(line).not.toContain("private-project");
  });
});

describe("existsWithTimeout", () => {
  it("returns the answer when it is in time", async () => {
    expect(await existsWithTimeout(async () => true, 50)).toBe(true);
    expect(await existsWithTimeout(async () => false, 50)).toBe(false);
  });

  it("returns undefined (unknown) on a throw or a timeout", async () => {
    expect(await existsWithTimeout(async () => { throw new Error("x"); }, 50)).toBeUndefined();
    expect(await existsWithTimeout(() => new Promise<boolean>(() => undefined), 10)).toBeUndefined();
  });
});
