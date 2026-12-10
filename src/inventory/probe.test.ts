import { describe, expect, it, vi } from "vitest";
import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { READ_TIMEOUT_MS, createAreaRead, createVersionProbe } from "./probe.js";
import type { AreaDeps, VersionUpdate, VersionDeps } from "./probe.js";

const PATHS: Record<Provider, string> = {
  "claude-code": "/opt/jarbas-test/bin/claude",
  codex: "/opt/jarbas-test/bin/codex",
  opencode: "/opt/jarbas-test/bin/opencode",
};
const FOUND = (provider: Provider): CliDetection => ({ cli: "found", path: PATHS[provider] });
const NOT_FOUND: CliDetection = { cli: "not-found" };

function lister(provider: Provider, detect: () => Promise<CliDetection>): SessionLister {
  return { provider, detect, list: async () => { throw new Error("the inventory never lists"); } };
}

interface Setup {
  detections?: Partial<Record<Provider, () => Promise<CliDetection>>>;
  allowed?: () => Promise<ReadonlySet<Provider>>;
  versions?: Partial<Record<Provider, () => Promise<string | undefined>>>;
  detectTimeoutMs?: number;
  readTimeoutMs?: number;
  /** The link lookup for the install method. The test paths are links to nothing: by default each resolves to itself. */
  realpath?: (file: string) => Promise<string>;
}

/** A read that never answers. */
const NEVER = <T,>(): Promise<T> => new Promise<T>(() => undefined);

function setup({ detections = {}, allowed = async () => new Set(providerSchema.options), versions = {}, detectTimeoutMs = 50, readTimeoutMs, realpath = async (file: string) => file }: Setup = {}) {
  const checkVersion = vi.fn<VersionDeps["checkVersion"]>(async (program) => {
    const provider = providerSchema.options.find((candidate) => PATHS[candidate] === program);
    return provider ? (versions[provider]?.() ?? "1.2.3") : undefined;
  });
  const allowedSpy = vi.fn(allowed);
  const deps: VersionDeps = {
    listers: providerSchema.options.map((provider) => lister(provider, detections[provider] ?? (async () => FOUND(provider)))),
    detectTimeoutMs, allowed: allowedSpy, checkVersion, readTimeoutMs, realpath,
  };
  const updates: VersionUpdate[] = [];
  const collect = (update: VersionUpdate): void => { updates.push(update); };
  const run = (signal: AbortSignal = new AbortController().signal): Promise<void> => createVersionProbe(deps)(collect, signal);
  const of = (provider: Provider): VersionUpdate[] => updates.filter((update) => update.provider === provider);
  return { checkVersion, allowedSpy, deps, updates, run, of, collect };
}

describe("createVersionProbe", () => {
  it("reports installed, then the parsed version, for every found provider whose CLI is checked", async () => {
    const { run, of, checkVersion } = setup({ versions: { "claude-code": async () => "2.1.150", codex: async () => "0.167.2", opencode: async () => "2.4.2" } });
    await run();
    expect(of("claude-code")).toEqual([{ provider: "claude-code", installed: true, method: "unknown" }, { provider: "claude-code", version: { state: "version", version: "2.1.150" } }]);
    expect(of("codex").at(-1)).toEqual({ provider: "codex", version: { state: "version", version: "0.167.2" } });
    expect(of("opencode").at(-1)).toEqual({ provider: "opencode", version: { state: "version", version: "2.4.2" } });
    expect(checkVersion.mock.calls.map(([program]) => program).sort()).toEqual(Object.values(PATHS).sort());
  });

  it("reports unknown when the check came back with nothing", async () => {
    const { run, of } = setup({ versions: { codex: async () => undefined } });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: true, method: "unknown" }, { provider: "codex", version: { state: "unknown" } }]);
  });

  it("reports unknown, not a failure, when the check throws", async () => {
    const { run, of } = setup({ versions: { codex: async () => { throw new Error("SECRET /Users/someone"); } } });
    await run();
    expect(of("codex").at(-1)).toEqual({ provider: "codex", version: { state: "unknown" } });
    expect(JSON.stringify(of("codex"))).not.toContain("SECRET");
  });

  it("starts nothing and says `none` for a provider that is not found", async () => {
    const { run, of, checkVersion } = setup({ detections: { codex: async () => NOT_FOUND } });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: false }, { provider: "codex", version: { state: "none" } }]);
    expect(checkVersion.mock.calls.map(([program]) => program)).not.toContain(PATHS.codex);
    expect(checkVersion).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a detection that throws", async (): Promise<CliDetection> => { throw new Error("boom"); }],
    ["a detection that never answers", () => new Promise<CliDetection>(() => undefined)],
    ["a found program without a path", async (): Promise<CliDetection> => ({ cli: "found" })],
    ["a found program with a relative path", async (): Promise<CliDetection> => ({ cli: "found", path: "bin/codex" })],
  ])("counts %s as not found and starts nothing", async (_name, detect) => {
    const { run, of, checkVersion } = setup({ detections: { codex: detect } });
    await run();
    expect(of("codex")[0]).toEqual({ provider: "codex", installed: false });
    expect(checkVersion).not.toHaveBeenCalledWith(expect.stringContaining("codex"));
  });

  it("counts a provider without a lister as not found", async () => {
    const { deps, collect, updates } = setup();
    await createVersionProbe({ ...deps, listers: deps.listers.filter((candidate) => candidate.provider !== "opencode") })(collect, new AbortController().signal);
    expect(updates.filter((update) => "provider" in update && update.provider === "opencode")[0]).toEqual({ provider: "opencode", installed: false });
  });

  it("starts nothing, and says `not-checked`, for a found provider whose CLI is not checked", async () => {
    const { run, of, checkVersion } = setup({ allowed: async () => new Set<Provider>(["claude-code"]) });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: true, method: "unknown" }, { provider: "codex", version: { state: "not-checked" } }]);
    expect(of("opencode").at(-1)).toEqual({ provider: "opencode", version: { state: "not-checked" } });
    expect(checkVersion.mock.calls.map(([program]) => program)).toEqual([PATHS["claude-code"]]);
  });

  it.each([
    ["no CLI checked", async () => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.jarbas/config.json"); }],
  ])("starts no program for %s", async (_name, allowed) => {
    const { run, updates, checkVersion } = setup({ allowed });
    await run();
    expect(checkVersion).not.toHaveBeenCalled();
    expect(updates.filter((update) => "version" in update).map((update) => "version" in update && update.version.state)).toEqual(["not-checked", "not-checked", "not-checked"]);
  });

  it("reads the setup again on every run", async () => {
    const { run, allowedSpy } = setup();
    await run();
    await run();
    expect(allowedSpy).toHaveBeenCalledTimes(2);
  });

  it("runs the three providers in parallel: a slow one does not hold the others back", async () => {
    let release: (version: string) => void = () => undefined;
    const { run, of, updates } = setup({ versions: { "claude-code": () => new Promise<string>((resolve) => { release = resolve; }) } });
    const done = run();
    await vi.waitFor(() => { expect(of("codex").at(-1)).toMatchObject({ version: { state: "version" } }); });
    expect(of("opencode").at(-1)).toMatchObject({ version: { state: "version" } });
    expect(of("claude-code")).toEqual([{ provider: "claude-code", installed: true, method: "unknown" }]);
    release("2.0.0");
    await done;
    expect(updates).toHaveLength(6);
  });

  it("detects under the given timeout: a detection that never answers does not hold the run", async () => {
    const { run, of } = setup({ detections: { opencode: () => new Promise<CliDetection>(() => undefined) }, detectTimeoutMs: 20 });
    await run();
    expect(of("opencode")).toEqual([{ provider: "opencode", installed: false }, { provider: "opencode", version: { state: "none" } }]);
  });

  describe("when it is aborted", () => {
    it("starts nothing when it was aborted before it began", async () => {
      const { run, updates, checkVersion, allowedSpy } = setup();
      const controller = new AbortController();
      controller.abort();
      await run(controller.signal);
      expect(checkVersion).not.toHaveBeenCalled();
      expect(allowedSpy).not.toHaveBeenCalled();
      expect(updates).toEqual([]);
    });

    it("starts nothing, and reports nothing, when it is aborted while detection is still running", async () => {
      let found: (detection: CliDetection) => void = () => undefined;
      const { run, updates, checkVersion } = setup({ detections: { codex: () => new Promise<CliDetection>((resolve) => { found = resolve; }) }, detectTimeoutMs: 5000 });
      const controller = new AbortController();
      const done = run(controller.signal);
      await vi.waitFor(() => { expect(checkVersion).toHaveBeenCalledTimes(2); }); // The other two providers were already checked.
      controller.abort();
      found(FOUND("codex"));
      await done;
      expect(checkVersion).toHaveBeenCalledTimes(2);
      expect(checkVersion.mock.calls.map(([program]) => program)).not.toContain(PATHS.codex);
      expect(updates.filter((update) => "provider" in update && update.provider === "codex")).toEqual([]);
    });

    it("starts nothing when it is aborted while the setup is being read", async () => {
      let answer: (granted: ReadonlySet<Provider>) => void = () => undefined;
      const { run, updates, checkVersion } = setup({ allowed: () => new Promise<ReadonlySet<Provider>>((resolve) => { answer = resolve; }) });
      const controller = new AbortController();
      const done = run(controller.signal);
      await vi.waitFor(() => { expect(updates.filter((update) => "installed" in update)).toHaveLength(3); });
      controller.abort();
      answer(new Set(providerSchema.options));
      await done;
      expect(checkVersion).not.toHaveBeenCalled();
      expect(updates.filter((update) => "version" in update)).toEqual([]);
    });

    it("gives the running checks the signal, and reports nothing for a check that ended after the abort", async () => {
      const controller = new AbortController();
      const { run, updates, checkVersion } = setup({ versions: { codex: async () => { controller.abort(); return "0.1.0"; } } });
      await run(controller.signal);
      expect(checkVersion.mock.calls.every(([, signal]) => signal === controller.signal)).toBe(true);
      expect(updates.filter((update) => "provider" in update && update.provider === "codex" && "version" in update)).toEqual([]);
    });
  });

  it("counts a setup read that never answers as nothing checked, so no version check holds the run", async () => {
    const { run, of, checkVersion } = setup({ allowed: () => NEVER<ReadonlySet<Provider>>(), readTimeoutMs: 20 });
    await run();
    expect(checkVersion).not.toHaveBeenCalled();
    expect(of("codex").at(-1)).toEqual({ provider: "codex", version: { state: "not-checked" } });
  });


  it("puts the program path into no update", async () => {
    const { run, updates } = setup();
    await run();
    expect(JSON.stringify(updates)).not.toContain("/opt/jarbas-test");
  });

  describe("the install method", () => {
    const REAL: Record<Provider, string> = {
      "claude-code": "/Users/someone/.local/share/claude/versions/2.1.150",
      codex: "/opt/homebrew/Caskroom/codex/0.167.2/codex-aarch64-apple-darwin",
      opencode: "/Users/someone/.nvm/versions/node/v22.13.0/lib/node_modules/opencode-ai/bin/opencode",
    };
    const resolve = async (file: string): Promise<string> => {
      const provider = providerSchema.options.find((candidate) => PATHS[candidate] === file);
      if (provider === undefined) throw new Error(`ENOENT: no such file ${file}`);
      return REAL[provider];
    };

    it("resolves the links of every found program, checked or not, and reports only the label with installed", async () => {
      const realpath = vi.fn(resolve);
      const { run, of, checkVersion } = setup({ realpath, allowed: async () => new Set<Provider>(["claude-code"]) });
      await run();
      expect(of("claude-code")[0]).toEqual({ provider: "claude-code", installed: true, method: "native" });
      expect(of("codex")[0]).toEqual({ provider: "codex", installed: true, method: "homebrew" });
      expect(of("opencode")[0]).toEqual({ provider: "opencode", installed: true, method: "nvm" });
      expect(realpath.mock.calls.map(([file]) => file).sort()).toEqual(Object.values(PATHS).sort());
      expect(checkVersion).toHaveBeenCalledOnce(); // The lookup starts nothing: only the checked CLI's version check runs.
    });

    it("puts neither the detected nor the resolved path into any update", async () => {
      const { run, updates } = setup({ realpath: resolve });
      await run();
      const text = JSON.stringify(updates);
      for (const file of [...Object.values(PATHS), ...Object.values(REAL)]) expect(text).not.toContain(file);
      expect(text).not.toMatch(/\/Users\/|\/opt\/|node_modules/);
    });

    it("reports unknown, still installed, when the lookup fails or never answers, and looks up nothing for a program that was not found", async () => {
      const realpath = vi.fn(async (file: string): Promise<string> => {
        if (file === PATHS.codex) return NEVER<string>();
        throw new Error(`EACCES: permission denied, realpath '${file}'`);
      });
      const { run, of } = setup({ realpath, detections: { opencode: async () => NOT_FOUND }, detectTimeoutMs: 20 });
      await run();
      expect(of("claude-code")[0]).toEqual({ provider: "claude-code", installed: true, method: "unknown" });
      expect(of("codex")[0]).toEqual({ provider: "codex", installed: true, method: "unknown" });
      expect(of("opencode")[0]).toEqual({ provider: "opencode", installed: false });
      expect(realpath.mock.calls.map(([file]) => file)).not.toContain(PATHS.opencode);
    });
  });
});

describe("createAreaRead (the MCP servers and the Skills areas share it)", () => {
  /** What a reader returns in these tests. */
  interface Held { items: string[] }
  const BOTH: ReadonlySet<Provider> = new Set<Provider>(["claude-code", "codex"]);
  const HELD: Held = { items: ["docs"] };
  const FAILED: Held = { items: ["failed"] };

  interface AreaSetup {
    allowed?: () => Promise<ReadonlySet<Provider>>;
    read?: (allowed: ReadonlySet<Provider>, signal: AbortSignal) => Promise<Held>;
    readTimeoutMs?: number;
  }

  function areaSetup({ allowed = async () => BOTH, read = async () => HELD, readTimeoutMs }: AreaSetup = {}) {
    const allowedSpy = vi.fn(allowed);
    const readSpy = vi.fn(read);
    const failedSpy = vi.fn<AreaDeps<Held>["failed"]>(() => FAILED);
    const deps: AreaDeps<Held> = { allowed: allowedSpy, read: readSpy, failed: failedSpy, readTimeoutMs };
    const run = (signal: AbortSignal = new AbortController().signal, only?: Provider) => createAreaRead(deps)(signal, only);
    return { allowedSpy, readSpy, failedSpy, run };
  }

  it("reads one CLI alone when asked for it (an agent's overview), and nothing when the setup does not allow that CLI", async () => {
    const { run, readSpy } = areaSetup({ allowed: async () => new Set<Provider>(["codex"]) });
    expect(await run(undefined, "codex")).toEqual({ state: "read", ...HELD });
    expect(readSpy).toHaveBeenCalledExactlyOnceWith(new Set(["codex"]), expect.any(AbortSignal));
    expect(await run(undefined, "claude-code")).toEqual({ state: "not-checked" });
    expect(readSpy).toHaveBeenCalledOnce();
  });

  it("narrows a read of both CLIs to the one asked for", async () => {
    const { run, readSpy } = areaSetup();
    await run(undefined, "claude-code");
    expect(readSpy).toHaveBeenCalledExactlyOnceWith(new Set(["claude-code"]), expect.any(AbortSignal));
  });

  it("reads what the allowed providers may be read, and returns what it held as the one result", async () => {
    const { run, readSpy } = areaSetup();
    expect(await run()).toEqual({ state: "read", ...HELD });
    expect(readSpy).toHaveBeenCalledExactlyOnceWith(BOTH, expect.any(AbortSignal));
  });

  it.each([
    ["no CLI is allowed (the feature or every CLI is unchecked)", async (): Promise<ReadonlySet<Provider>> => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.jarbas/config.json"); }],
    ["a config read that never answers", () => NEVER<ReadonlySet<Provider>>()],
  ])("reads nothing, and says `not-checked`, for %s", async (_name, allowed) => {
    const { run, readSpy } = areaSetup({ allowed, readTimeoutMs: 20 });
    expect(await run()).toEqual({ state: "not-checked" });
    expect(readSpy).not.toHaveBeenCalled();
  });

  it("reads the setup again on every run", async () => {
    const { run, allowedSpy } = areaSetup();
    await run();
    await run();
    expect(allowedSpy).toHaveBeenCalledTimes(2);
  });

  it("asks for nothing when it was aborted before it began", async () => {
    const { run, allowedSpy, readSpy } = areaSetup();
    const controller = new AbortController();
    controller.abort();
    await run(controller.signal);
    expect([allowedSpy, readSpy].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });

  it("bounds every config read at 2 seconds", () => {
    expect(READ_TIMEOUT_MS).toBe(2000);
  });

  it.each([
    ["rejects, with nothing of the failure", async (): Promise<Held> => { throw new Error("SECRET /Users/someone/.claude.json"); }],
    ["throws before it returns a promise", ((): Promise<Held> => { throw new Error("SECRET /Users/someone/.claude.json"); })],
  ])("returns the area's `failed` value, built from the providers that were allowed, when the read %s", async (_name, read) => {
    const { run, failedSpy } = areaSetup({ read });
    const result = await run();
    expect(result).toEqual({ state: "read", ...FAILED });
    expect(failedSpy).toHaveBeenCalledExactlyOnceWith(BOTH);
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });

  it("returns the `failed` value after the deadline for a read that never ends, stops its walk, and lets the next run start and answer", async () => {
    const signals: AbortSignal[] = [];
    let stalled = true;
    const { run, failedSpy } = areaSetup({ read: (_allowed, signal) => { signals.push(signal); return stalled ? NEVER<Held>() : Promise.resolve(HELD); }, readTimeoutMs: 20 });
    expect(await run()).toEqual({ state: "read", ...FAILED }); // Resolves: it is not held by the read.
    expect(failedSpy).toHaveBeenCalledExactlyOnceWith(BOTH);
    expect(signals[0]?.aborted).toBe(true);
    stalled = false;
    expect(await run()).toEqual({ state: "read", ...HELD });
    expect(signals[1]?.aborted).toBe(true); // A finished walk is stopped too: nothing runs on after the read.
  });

  it("ends at once when it is aborted while the read is stuck, without waiting for the deadline, and stops the walk", async () => {
    const signals: AbortSignal[] = [];
    const { run, readSpy } = areaSetup({ read: (_allowed, signal) => { signals.push(signal); return NEVER<Held>(); }, readTimeoutMs: 60_000 });
    const controller = new AbortController();
    const done = run(controller.signal);
    await vi.waitFor(() => { expect(readSpy).toHaveBeenCalledOnce(); });
    controller.abort();
    await done; // A step that waited for the 60 second deadline would fail the test by its own time limit.
    expect(signals[0]?.aborted).toBe(true);
  });

  it.each(["while the setup is being read", "while the files are being read"])("opens nothing more when it is aborted %s", async (when) => {
    let answer: (allowed: ReadonlySet<Provider>) => void = () => undefined;
    let finish: (held: Held) => void = () => undefined;
    const reading = when === "while the files are being read";
    const { run, readSpy, allowedSpy, failedSpy } = areaSetup({
      allowed: reading ? async () => BOTH : () => new Promise<ReadonlySet<Provider>>((resolve) => { answer = resolve; }),
      read: () => new Promise<Held>((resolve) => { finish = resolve; }),
    });
    const controller = new AbortController();
    const done = run(controller.signal);
    await vi.waitFor(() => { expect(reading ? readSpy : allowedSpy).toHaveBeenCalledOnce(); }); // The step the abort has to catch is running.
    controller.abort();
    answer(BOTH);
    finish(HELD);
    expect(await done).toEqual({ state: "not-checked" }); // The runner drops it; `failed` is not asked for an aborted run.
    expect(failedSpy).not.toHaveBeenCalled();
    expect(readSpy).toHaveBeenCalledTimes(reading ? 1 : 0);
  });
});
