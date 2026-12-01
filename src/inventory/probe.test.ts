import { describe, expect, it, vi } from "vitest";
import type { Provider } from "../catalog/catalog.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { INVENTORY_PROVIDERS, createInventoryProbe } from "./probe.js";
import type { InventoryDeps, ProbeUpdate } from "./probe.js";

const PATHS: Record<Provider, string> = {
  "claude-code": "/opt/mirante-test/bin/claude",
  codex: "/opt/mirante-test/bin/codex",
  opencode: "/opt/mirante-test/bin/opencode",
};
const FOUND = (provider: Provider): CliDetection => ({ cli: "found", path: PATHS[provider] });
const NOT_FOUND: CliDetection = { cli: "not-found" };

function lister(provider: Provider, detect: () => Promise<CliDetection>): SessionLister {
  return { provider, detect, list: async () => { throw new Error("the inventory never lists"); } };
}

interface Setup {
  detections?: Partial<Record<Provider, () => Promise<CliDetection>>>;
  granted?: () => Promise<ReadonlySet<Provider>>;
  versions?: Partial<Record<Provider, () => Promise<string | undefined>>>;
  detectTimeoutMs?: number;
}

function setup({ detections = {}, granted = async () => new Set(INVENTORY_PROVIDERS), versions = {}, detectTimeoutMs = 50 }: Setup = {}) {
  const checkVersion = vi.fn<InventoryDeps["checkVersion"]>(async (program) => {
    const provider = INVENTORY_PROVIDERS.find((candidate) => PATHS[candidate] === program);
    return provider ? (versions[provider]?.() ?? "1.2.3") : undefined;
  });
  const grantedSpy = vi.fn(granted);
  const deps: InventoryDeps = {
    listers: INVENTORY_PROVIDERS.map((provider) => lister(provider, detections[provider] ?? (async () => FOUND(provider)))),
    detectTimeoutMs, granted: grantedSpy, checkVersion,
  };
  const updates: ProbeUpdate[] = [];
  const run = (signal: AbortSignal = new AbortController().signal): Promise<void> => createInventoryProbe(deps)((update) => { updates.push(update); }, signal);
  const of = (provider: Provider): ProbeUpdate[] => updates.filter((update) => update.provider === provider);
  return { checkVersion, grantedSpy, deps, updates, run, of };
}

describe("createInventoryProbe", () => {
  it("reports installed, then the parsed version, for every found provider with consent", async () => {
    const { run, of, checkVersion } = setup({ versions: { "claude-code": async () => "2.1.150", codex: async () => "0.167.2", opencode: async () => "2.4.2" } });
    await run();
    expect(of("claude-code")).toEqual([{ provider: "claude-code", installed: true }, { provider: "claude-code", version: { state: "version", version: "2.1.150" } }]);
    expect(of("codex").at(-1)).toEqual({ provider: "codex", version: { state: "version", version: "0.167.2" } });
    expect(of("opencode").at(-1)).toEqual({ provider: "opencode", version: { state: "version", version: "2.4.2" } });
    expect(checkVersion.mock.calls.map(([program]) => program).sort()).toEqual(Object.values(PATHS).sort());
  });

  it("reports unknown when the check came back with nothing", async () => {
    const { run, of } = setup({ versions: { codex: async () => undefined } });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: true }, { provider: "codex", version: { state: "unknown" } }]);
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
    const { deps, updates } = setup();
    await createInventoryProbe({ ...deps, listers: deps.listers.filter((candidate) => candidate.provider !== "opencode") })((update) => { updates.push(update); }, new AbortController().signal);
    expect(updates.filter((update) => update.provider === "opencode")[0]).toEqual({ provider: "opencode", installed: false });
  });

  it("starts nothing, and says `not-checked`, for a found provider without granted consent", async () => {
    const { run, of, checkVersion } = setup({ granted: async () => new Set<Provider>(["claude-code"]) });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: true }, { provider: "codex", version: { state: "not-checked" } }]);
    expect(of("opencode").at(-1)).toEqual({ provider: "opencode", version: { state: "not-checked" } });
    expect(checkVersion.mock.calls.map(([program]) => program)).toEqual([PATHS["claude-code"]]);
  });

  it.each([
    ["no consent at all", async () => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.mirante/config.json"); }],
  ])("starts no program for %s", async (_name, granted) => {
    const { run, updates, checkVersion } = setup({ granted });
    await run();
    expect(checkVersion).not.toHaveBeenCalled();
    expect(updates.filter((update) => "version" in update).map((update) => "version" in update && update.version.state)).toEqual(["not-checked", "not-checked", "not-checked"]);
  });

  it("reads the consent again on every run", async () => {
    const { run, grantedSpy } = setup();
    await run();
    await run();
    expect(grantedSpy).toHaveBeenCalledTimes(2);
  });

  it("runs the three providers in parallel: a slow one does not hold the others back", async () => {
    let release: (version: string) => void = () => undefined;
    const { run, of, updates } = setup({ versions: { "claude-code": () => new Promise<string>((resolve) => { release = resolve; }) } });
    const done = run();
    await vi.waitFor(() => { expect(of("codex").at(-1)).toMatchObject({ version: { state: "version" } }); });
    expect(of("opencode").at(-1)).toMatchObject({ version: { state: "version" } });
    expect(of("claude-code")).toEqual([{ provider: "claude-code", installed: true }]);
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
      const { run, updates, checkVersion, grantedSpy } = setup();
      const controller = new AbortController();
      controller.abort();
      await run(controller.signal);
      expect(checkVersion).not.toHaveBeenCalled();
      expect(grantedSpy).not.toHaveBeenCalled();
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
      expect(updates.filter((update) => update.provider === "codex")).toEqual([]);
    });

    it("starts nothing when it is aborted while the consent is being read", async () => {
      let answer: (granted: ReadonlySet<Provider>) => void = () => undefined;
      const { run, updates, checkVersion } = setup({ granted: () => new Promise<ReadonlySet<Provider>>((resolve) => { answer = resolve; }) });
      const controller = new AbortController();
      const done = run(controller.signal);
      await vi.waitFor(() => { expect(updates.filter((update) => "installed" in update)).toHaveLength(3); });
      controller.abort();
      answer(new Set(INVENTORY_PROVIDERS));
      await done;
      expect(checkVersion).not.toHaveBeenCalled();
      expect(updates.filter((update) => "version" in update)).toEqual([]);
    });

    it("gives the running checks the signal, and reports nothing for a check that ended after the abort", async () => {
      const controller = new AbortController();
      const { run, updates, checkVersion } = setup({ versions: { codex: async () => { controller.abort(); return "0.1.0"; } } });
      await run(controller.signal);
      expect(checkVersion.mock.calls.every(([, signal]) => signal === controller.signal)).toBe(true);
      expect(updates.filter((update) => update.provider === "codex" && "version" in update)).toEqual([]);
    });
  });

  it("puts the program path into no update", async () => {
    const { run, updates } = setup();
    await run();
    expect(JSON.stringify(updates)).not.toContain("/opt/mirante-test");
  });
});
