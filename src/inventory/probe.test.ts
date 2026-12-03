import { describe, expect, it, vi } from "vitest";
import { providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { READ_TIMEOUT_MS, createMcpProbe, createSkillsProbe, createVersionProbe } from "./probe.js";
import type { McpDeps, ProbeUpdate, SkillsDeps, VersionDeps } from "./probe.js";
import type { McpRead } from "./mcp-read.js";
import type { SkillsRead } from "./skills-read.js";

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
  allowed?: () => Promise<ReadonlySet<Provider>>;
  versions?: Partial<Record<Provider, () => Promise<string | undefined>>>;
  detectTimeoutMs?: number;
  mcpAllowed?: () => Promise<ReadonlySet<Provider>>;
  readMcp?: (allowed: ReadonlySet<Provider>) => Promise<McpRead>;
  skillsAllowed?: () => Promise<ReadonlySet<Provider>>;
  readSkills?: (allowed: ReadonlySet<Provider>, signal: AbortSignal) => Promise<SkillsRead>;
  readTimeoutMs?: number;
}

/** A read that never answers. */
const NEVER = <T,>(): Promise<T> => new Promise<T>(() => undefined);

const MCP_BOTH: ReadonlySet<Provider> = new Set<Provider>(["claude-code", "codex"]);
const READ: McpRead = { "claude-code": { state: "servers", servers: [{ provider: "claude-code", name: "docs", type: "http", disabled: false }] }, codex: { state: "no-file" } };

const SKILLS_READ: SkillsRead = { "claude-code": { state: "read", skills: [{ provider: "claude-code", name: "pdf", source: "own" }], unreadable: false }, codex: { state: "off" } };

function setup({ detections = {}, allowed = async () => new Set(providerSchema.options), versions = {}, detectTimeoutMs = 50, mcpAllowed = async () => MCP_BOTH, readMcp = async () => READ, skillsAllowed = async () => MCP_BOTH, readSkills = async () => SKILLS_READ, readTimeoutMs }: Setup = {}) {
  const checkVersion = vi.fn<VersionDeps["checkVersion"]>(async (program) => {
    const provider = providerSchema.options.find((candidate) => PATHS[candidate] === program);
    return provider ? (versions[provider]?.() ?? "1.2.3") : undefined;
  });
  const allowedSpy = vi.fn(allowed);
  const mcpAllowedSpy = vi.fn(mcpAllowed);
  const readMcpSpy = vi.fn(readMcp);
  const deps: VersionDeps = {
    listers: providerSchema.options.map((provider) => lister(provider, detections[provider] ?? (async () => FOUND(provider)))),
    detectTimeoutMs, allowed: allowedSpy, checkVersion, readTimeoutMs,
  };
  const mcpDeps: McpDeps = { allowed: mcpAllowedSpy, readMcp: readMcpSpy, readTimeoutMs };
  const skillsAllowedSpy = vi.fn(skillsAllowed);
  const readSkillsSpy = vi.fn(readSkills);
  const skillsDeps: SkillsDeps = { allowed: skillsAllowedSpy, readSkills: readSkillsSpy, readTimeoutMs };
  // The provider, MCP, and skills updates are kept apart, so the provider tests do not depend on the other blocks.
  const updates: ProbeUpdate[] = [];
  const mcp: ProbeUpdate[] = [];
  const skills: ProbeUpdate[] = [];
  const collect = (update: ProbeUpdate): void => { ("mcp" in update ? mcp : "skills" in update ? skills : updates).push(update); };
  const run = (signal: AbortSignal = new AbortController().signal): Promise<void> => createVersionProbe(deps)(collect, signal);
  const runMcp = (signal: AbortSignal = new AbortController().signal): Promise<void> => createMcpProbe(mcpDeps)(collect, signal);
  const runSkills = (signal: AbortSignal = new AbortController().signal): Promise<void> => createSkillsProbe(skillsDeps)(collect, signal);
  const of = (provider: Provider): ProbeUpdate[] => updates.filter((update) => "provider" in update && update.provider === provider);
  return { checkVersion, allowedSpy, mcpAllowedSpy, readMcpSpy, skillsAllowedSpy, readSkillsSpy, deps, updates, mcp, skills, run, runMcp, runSkills, of, collect };
}

describe("createVersionProbe", () => {
  it("reports installed, then the parsed version, for every found provider whose CLI is checked", async () => {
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
    const { deps, collect, updates } = setup();
    await createVersionProbe({ ...deps, listers: deps.listers.filter((candidate) => candidate.provider !== "opencode") })(collect, new AbortController().signal);
    expect(updates.filter((update) => "provider" in update && update.provider === "opencode")[0]).toEqual({ provider: "opencode", installed: false });
  });

  it("starts nothing, and says `not-checked`, for a found provider whose CLI is not checked", async () => {
    const { run, of, checkVersion } = setup({ allowed: async () => new Set<Provider>(["claude-code"]) });
    await run();
    expect(of("codex")).toEqual([{ provider: "codex", installed: true }, { provider: "codex", version: { state: "not-checked" } }]);
    expect(of("opencode").at(-1)).toEqual({ provider: "opencode", version: { state: "not-checked" } });
    expect(checkVersion.mock.calls.map(([program]) => program)).toEqual([PATHS["claude-code"]]);
  });

  it.each([
    ["no CLI checked", async () => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.mirante/config.json"); }],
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
      const { run, updates, mcp, checkVersion, allowedSpy, mcpAllowedSpy } = setup();
      const controller = new AbortController();
      controller.abort();
      await run(controller.signal);
      expect(checkVersion).not.toHaveBeenCalled();
      expect(allowedSpy).not.toHaveBeenCalled();
      expect(mcpAllowedSpy).not.toHaveBeenCalled();
      expect([...updates, ...mcp]).toEqual([]);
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
    expect(JSON.stringify(updates)).not.toContain("/opt/mirante-test");
  });

  it("reads no MCP config file and lists no skill folder, and asks for neither permission: both areas read only when they open", async () => {
    const { run, mcp, skills, mcpAllowedSpy, readMcpSpy, skillsAllowedSpy, readSkillsSpy } = setup();
    await run();
    expect(mcpAllowedSpy).not.toHaveBeenCalled();
    expect(readMcpSpy).not.toHaveBeenCalled();
    expect(skillsAllowedSpy).not.toHaveBeenCalled();
    expect(readSkillsSpy).not.toHaveBeenCalled();
    expect([mcp, skills]).toEqual([[], []]);
  });
});

describe("createMcpProbe", () => {
  it("reads the files of the allowed providers, and reports what they held in one update", async () => {
    const { runMcp, mcp, readMcpSpy } = setup();
    await runMcp();
    expect(readMcpSpy).toHaveBeenCalledExactlyOnceWith(MCP_BOTH);
    expect(mcp).toEqual([{ mcp: { state: "read", ...READ } }]);
  });

  it.each([
    ["no CLI is allowed (the feature or every CLI is unchecked)", async (): Promise<ReadonlySet<Provider>> => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.mirante/config.json"); }],
  ])("opens no file, and says `not-checked`, for %s", async (_name, mcpAllowed) => {
    const { runMcp, mcp, readMcpSpy } = setup({ mcpAllowed });
    await runMcp();
    expect(readMcpSpy).not.toHaveBeenCalled();
    expect(mcp).toEqual([{ mcp: { state: "not-checked" } }]);
  });

  it("is independent of the version checks and of what is installed: it starts no program and reads no version permission", async () => {
    const { runMcp, mcp, checkVersion, allowedSpy, readMcpSpy } = setup({ allowed: async () => new Set<Provider>(), detections: { "claude-code": async () => NOT_FOUND, codex: async () => NOT_FOUND, opencode: async () => NOT_FOUND } });
    await runMcp();
    expect(checkVersion).not.toHaveBeenCalled();
    expect(allowedSpy).not.toHaveBeenCalled();
    expect(readMcpSpy).toHaveBeenCalledOnce();
    expect(mcp).toEqual([{ mcp: { state: "read", ...READ } }]);
  });

  it("opens no file and reads no setup when it was aborted before it began", async () => {
    const { runMcp, mcp, mcpAllowedSpy, readMcpSpy } = setup();
    const controller = new AbortController();
    controller.abort();
    await runMcp(controller.signal);
    expect(mcpAllowedSpy).not.toHaveBeenCalled();
    expect(readMcpSpy).not.toHaveBeenCalled();
    expect(mcp).toEqual([]);
  });

  it("reports both files as unreadable when the read rejects, with nothing of the failure", async () => {
    const { runMcp, mcp } = setup({ readMcp: async () => { throw new Error("SECRET /Users/someone/.claude.json"); } });
    await runMcp();
    expect(mcp).toEqual([{ mcp: { state: "read", "claude-code": { state: "unreadable" }, codex: { state: "unreadable" } } }]);
  });

  it("reads the setup again on every run", async () => {
    const { runMcp, mcpAllowedSpy } = setup();
    await runMcp();
    await runMcp();
    expect(mcpAllowedSpy).toHaveBeenCalledTimes(2);
  });

  it("bounds every config read at 2 seconds", () => {
    expect(READ_TIMEOUT_MS).toBe(2000);
  });

  it("turns a read of the files that never answers into `unreadable` after the deadline, and the next run starts and reports", async () => {
    let stalled = true;
    const { runMcp, mcp, readMcpSpy } = setup({ readMcp: () => (stalled ? NEVER<McpRead>() : Promise.resolve(READ)), readTimeoutMs: 20 });
    await runMcp(); // Resolves: it is not held by the read.
    expect(mcp).toEqual([{ mcp: { state: "read", "claude-code": { state: "unreadable" }, codex: { state: "unreadable" } } }]);
    stalled = false;
    await runMcp();
    expect(readMcpSpy).toHaveBeenCalledTimes(2);
    expect(mcp.at(-1)).toEqual({ mcp: { state: "read", ...READ } });
  });

  it("counts a setup read that never answers as nothing allowed, and opens no file", async () => {
    const { runMcp, mcp, readMcpSpy } = setup({ mcpAllowed: () => NEVER<ReadonlySet<Provider>>(), readTimeoutMs: 20 });
    await runMcp();
    expect(mcp).toEqual([{ mcp: { state: "not-checked" } }]);
    expect(readMcpSpy).not.toHaveBeenCalled();
  });

  it("ends at once when it is aborted while a read is stuck, without waiting for the deadline", async () => {
    const { runMcp, mcp, readMcpSpy } = setup({ readMcp: () => NEVER<McpRead>(), readTimeoutMs: 60_000 });
    const controller = new AbortController();
    const done = runMcp(controller.signal);
    await vi.waitFor(() => { expect(readMcpSpy).toHaveBeenCalledOnce(); });
    controller.abort();
    await done; // A step that waited for the 60 second deadline would fail the test by its own time limit.
    expect(mcp).toEqual([]);
  });

  it.each(["while the setup is being read", "while the files are being read"])("reports nothing, and opens nothing more, when it is aborted %s", async (when) => {
    let answer: (allowed: ReadonlySet<Provider>) => void = () => undefined;
    let finish: (read: McpRead) => void = () => undefined;
    const reading = when === "while the files are being read";
    const { runMcp, mcp, readMcpSpy, mcpAllowedSpy } = setup({
      mcpAllowed: reading ? async () => MCP_BOTH : () => new Promise<ReadonlySet<Provider>>((resolve) => { answer = resolve; }),
      readMcp: () => new Promise<McpRead>((resolve) => { finish = resolve; }),
    });
    const controller = new AbortController();
    const done = runMcp(controller.signal);
    await vi.waitFor(() => { expect(reading ? readMcpSpy : mcpAllowedSpy).toHaveBeenCalledOnce(); }); // The step the abort has to catch is running.
    controller.abort();
    answer(MCP_BOTH);
    finish(READ);
    await done;
    expect(mcp).toEqual([]);
    expect(readMcpSpy).toHaveBeenCalledTimes(reading ? 1 : 0);
  });
});


describe("createSkillsProbe", () => {
  it("lists the folders of the allowed providers, and reports what they held in one update", async () => {
    const { runSkills, skills, readSkillsSpy } = setup();
    await runSkills();
    expect(readSkillsSpy).toHaveBeenCalledExactlyOnceWith(MCP_BOTH, expect.any(AbortSignal));
    expect(skills).toEqual([{ skills: { state: "read", ...SKILLS_READ } }]);
  });

  it.each([
    ["no CLI is allowed (the feature or every CLI is unchecked)", async (): Promise<ReadonlySet<Provider>> => new Set<Provider>()],
    ["a config that cannot be read", async (): Promise<ReadonlySet<Provider>> => { throw new Error("Cannot read config /Users/someone/.mirante/config.json"); }],
  ])("lists nothing, and says `not-checked`, for %s", async (_name, skillsAllowed) => {
    const { runSkills, skills, readSkillsSpy } = setup({ skillsAllowed });
    await runSkills();
    expect(readSkillsSpy).not.toHaveBeenCalled();
    expect(skills).toEqual([{ skills: { state: "not-checked" } }]);
  });

  it("asks only its own permission, starts no program, reads no MCP file, and reads the setup again on every run", async () => {
    const { runSkills, checkVersion, allowedSpy, mcpAllowedSpy, readMcpSpy, skillsAllowedSpy } = setup();
    await runSkills();
    await runSkills();
    expect([checkVersion, allowedSpy, mcpAllowedSpy, readMcpSpy].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0]);
    expect(skillsAllowedSpy).toHaveBeenCalledTimes(2);
  });

  it("asks for nothing when it was aborted before it began", async () => {
    const { runSkills, skills, skillsAllowedSpy, readSkillsSpy } = setup();
    const controller = new AbortController();
    controller.abort();
    await runSkills(controller.signal);
    expect([skillsAllowedSpy, readSkillsSpy].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
    expect(skills).toEqual([]);
  });

  it("reports both CLIs as unreadable when the listing rejects, with nothing of the failure", async () => {
    const { runSkills, skills } = setup({ readSkills: async () => { throw new Error("SECRET /Users/someone/.claude/skills"); } });
    await runSkills();
    expect(skills).toEqual([{ skills: { state: "read", "claude-code": { state: "read", skills: [], unreadable: true }, codex: { state: "read", skills: [], unreadable: true } } }]);
    expect(JSON.stringify(skills)).not.toContain("SECRET");
  });

  it("turns a listing that never ends into `unreadable` after the deadline and stops its walk, then lets the next run start and report", async () => {
    const signals: AbortSignal[] = [];
    let stalled = true;
    const { runSkills, skills } = setup({ readSkills: (_allowed, signal) => { signals.push(signal); return stalled ? NEVER<SkillsRead>() : Promise.resolve(SKILLS_READ); }, readTimeoutMs: 20 });
    await runSkills(); // Resolves: it is not held by the listing.
    expect(skills).toEqual([{ skills: { state: "read", "claude-code": { state: "read", skills: [], unreadable: true }, codex: { state: "read", skills: [], unreadable: true } } }]);
    expect(signals[0]?.aborted).toBe(true);
    stalled = false;
    await runSkills();
    expect(skills.at(-1)).toEqual({ skills: { state: "read", ...SKILLS_READ } });
    expect(signals[1]?.aborted).toBe(true); // A finished walk is stopped too: nothing runs on after the probe.
  });

  it("marks only the allowed CLI unreadable when the listing fails or runs out of time: the CLI that was not allowed stays off", async () => {
    const ONLY_CODEX: ReadonlySet<Provider> = new Set<Provider>(["codex"]);
    const expected = { skills: { state: "read", "claude-code": { state: "off" }, codex: { state: "read", skills: [], unreadable: true } } };
    for (const readSkills of [async (): Promise<SkillsRead> => { throw new Error("SECRET"); }, () => NEVER<SkillsRead>()]) {
      const { runSkills, skills } = setup({ skillsAllowed: async () => ONLY_CODEX, readSkills, readTimeoutMs: 20 });
      await runSkills();
      expect(skills).toEqual([expected]);
    }
  });

  it("ends at once when it is aborted while the listing is stuck, stops the walk, and reports nothing", async () => {
    const signals: AbortSignal[] = [];
    const { runSkills, skills, readSkillsSpy } = setup({ readSkills: (_allowed, signal) => { signals.push(signal); return NEVER<SkillsRead>(); }, readTimeoutMs: 60_000 });
    const controller = new AbortController();
    const done = runSkills(controller.signal);
    await vi.waitFor(() => { expect(readSkillsSpy).toHaveBeenCalledOnce(); });
    controller.abort();
    await done; // A step that waited for the 60 second deadline would fail the test by its own time limit.
    expect(skills).toEqual([]);
    expect(signals[0]?.aborted).toBe(true);
  });
});
