import fs from "node:fs/promises";
import path from "node:path";
import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, discovered, fakeCodexLister, fakeLister, fakeOpencodeLister, NOW, oldOpencodeLister } from "../../test/cli-harness.js";
import { INVENTORY_QUESTION, consentText } from "../discovery/consent.js";
import { ProviderUnavailableError } from "../providers/types.js";
import type { ListResult, SessionLister } from "../providers/types.js";

const SENTINEL = "SENTINEL fix my secret login flow";

/**
 * A prompt fake that leaves the inventory question out (it answers no, unseen), so a test about the provider questions counts only
 * those. The inventory question has its own tests below.
 */
const skipInventory = (prompt: (question: string) => Promise<string>) => async (question: string): Promise<string> => (question === INVENTORY_QUESTION ? "n" : prompt(question));

describe("mirante sync", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const entries = async (): Promise<{ nativeSessionId: string; source: string }[]> =>
    (await harness.readJson(harness.catalogFile) as { entries: { nativeSessionId: string; source: string }[] }).entries;
  const discoveryConfig = async (): Promise<{ providers: Record<string, unknown> }> =>
    (await harness.readJson(harness.configFile) as { discovery: { providers: Record<string, unknown> } }).discovery;
  const consent = async (provider = "claude-code"): Promise<unknown> => (await discoveryConfig()).providers[provider];

  it("does nothing and says why when there is no consent and no terminal", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow("not a terminal");
    expect(list).not.toHaveBeenCalled();
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("grants consent with --yes, syncs, prints counts only, and shows the consent text on stderr", async () => {
    const { lister, list } = fakeLister([discovered("s1", { nativeTitle: "Secret-looking title" }), discovered("s2", { projectPath: "/tmp/scratch" })]);
    const output = await harness.run(["sync", "--yes"], { listers: [lister], tempRoots: undefined });
    expect(output).toBe("claude-code: CLI found, 2 sessions\nSynced: 1 added, 0 updated, 0 marked missing, 0 skipped, 1 filtered out.\n");
    expect(list).toHaveBeenCalledOnce();
    expect(await discoveryConfig()).toEqual({ providers: { "claude-code": { consent: "granted", consentAt: NOW } }, syncMode: "auto", include: [], exclude: [] });
    expect((await entries()).map((entry) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(harness.stderr).toContain(harness.catalogFile);
    expect(harness.stderr).toContain(harness.configFile);
  });

  it("states what is read, how, and what is saved before asking", async () => {
    const prompt = vi.fn(async () => "n");
    await harness.run(["sync"], { listers: [fakeLister([]).lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    for (const phrase of [
      "Claude Code", "listSessions", "beginning and end", "conversation files", "metadata only", "The title comes from Claude Code",
      "/rename", "generated from the conversation", "can reflect what was discussed", "A title that repeats the first prompt is dropped",
      "does not copy transcripts or other conversation content", "git branch, and session file size",
    ]) {
      expect(harness.stderr).toContain(phrase);
    }
    expect(harness.stderr).not.toContain("never saves the first prompt");
    expect(harness.stderr).not.toContain("as Claude Code reports it");
    expect(harness.stderr).not.toContain("does not save prompts");
    expect(prompt).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("[y/N]"));
  });

  it.each(["y", "Y", "yes", " YES "])("grants consent when a person answers %j", async (answer) => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: async () => answer });
    expect(list).toHaveBeenCalledOnce();
    expect(await consent()).toEqual({ consent: "granted", consentAt: NOW });
  });

  it.each(["n", "no", "", "maybe", "yes please no"])("stores a declined answer %j without reading anything", async (answer) => {
    const { lister, list } = fakeLister([discovered("s1")]);
    const output = await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: async () => answer });
    expect(output).toContain("declined");
    expect(list).not.toHaveBeenCalled();
    expect(await consent()).toEqual({ consent: "declined", consentAt: NOW });
    expect(await harness.exists(harness.catalogFile)).toBe(false);
  });

  it("does not ask again after a decline, and --yes does not override it", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    const prompt = vi.fn(async () => "n");
    await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow("Run `mirante config consent grant <provider>`");
    const output = await harness.run(["sync", "--yes"], { listers: [lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(output).toBe("claude-code: CLI found, consent declined, skipped (enable with: mirante config consent grant claude-code)\n");
    expect(prompt).toHaveBeenCalledOnce();
    expect(list).not.toHaveBeenCalled();
    expect(await consent()).toMatchObject({ consent: "declined" });
    await harness.run(["config", "consent", "grant", "claude-code"]);
    await harness.run(["sync"], { listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
  });

  it("does not ask again once consent is granted, even in a non-interactive shell", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await harness.run(["config", "consent", "grant"]);
    const output = await harness.run(["sync"], { listers: [lister] });
    expect(output).toContain("1 added");
    expect(list).toHaveBeenCalledOnce();
    expect(harness.stderr).toBe("");
  });

  it("applies the include and exclude filters from the config", async () => {
    await harness.run(["config", "consent", "grant"]);
    await harness.run(["config", "exclude", "add", "/work/secret"]);
    const { lister } = fakeLister([discovered("a", { projectPath: "/work/app" }), discovered("b", { projectPath: "/work/secret/x" })]);
    expect(await harness.run(["sync"], { listers: [lister] })).toContain("1 added, 0 updated, 0 marked missing, 0 skipped, 1 filtered out");
  });

  it("a second sync with nothing new reports zeros and leaves the catalog bytes alone", async () => {
    const { lister } = fakeLister([discovered("s1")]);
    await harness.run(["sync", "--yes"], { listers: [lister] });
    const before = await fs.readFile(harness.catalogFile, "utf8");
    expect(await harness.run(["sync"], { listers: [lister] })).toBe("claude-code: CLI found, 1 session\nSynced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("fails with a fixed message and the error name and code, and never prints the provider's error message", async () => {
    const lister = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: async (): Promise<ListResult> => { throw Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" }); } };
    const failure = await harness.run(["sync", "--yes"], { listers: [lister] }).then(() => new Error("did not fail"), (error: unknown) => error as Error);
    expect(failure.message).toBe("claude-code listing failed (RangeError, code E_LISTING)");
    expect(harness.stdout + harness.stderr + failure.message).not.toContain(SENTINEL);
  });

  it("warns on stderr, reports zero changes, and does not fail when a provider lists nothing but the catalog has seen entries", async () => {
    await harness.run(["sync", "--yes"], { listers: [fakeLister([discovered("s1")]).lister] });
    const before = await fs.readFile(harness.catalogFile, "utf8");
    harness.stderr = "";
    const output = await harness.run(["sync"], { listers: [fakeLister([]).lister] });
    expect(output).toBe("claude-code: CLI found, 0 sessions\nSynced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
    expect(harness.stderr).toBe("mirante: claude-code reported no sessions; existing entries were left unchanged\n");
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("rejects a config path with a terminal control character before anything is shown or written", async () => {
    await expect(harness.run(["--config", "bad\u001b[31m.json", "sync", "--yes"], { listers: [fakeLister([]).lister] })).rejects.toThrow("control characters are not allowed");
    expect(harness.stderr).not.toContain("\u001b");
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("fails when the catalog is locked and changes would be written", async () => {
    await fs.mkdir(path.dirname(harness.catalogFile), { recursive: true });
    await fs.writeFile(`${harness.catalogFile}.lock`, "owned by another writer");
    await expect(harness.run(["sync", "--yes"], { listers: [fakeLister([discovered("s1")]).lister] })).rejects.toThrow("Catalog is locked");
  });

  it("uses an explicit --catalog and --config, and the config does not follow --catalog", async () => {
    const { lister } = fakeLister([discovered("s1")]);
    await harness.run(["--catalog", "elsewhere/catalog.json", "--config", "cfg/config.json", "sync", "--yes"], { listers: [lister] });
    expect(await harness.exists(path.join(harness.project, "elsewhere", "catalog.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.project, "cfg", "config.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
    await harness.run(["config", "consent", "grant"]);
    await harness.run(["--catalog", "third/catalog.json", "sync"], { listers: [lister] });
    expect(await harness.exists(path.join(harness.project, "third", "catalog.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.home, ".mirante", "catalog.json"))).toBe(false);
  });
});

describe("mirante list with discovery", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const grant = async (): Promise<void> => { await harness.run(["config", "consent", "grant"]); };
  const json = async (extra: string[] = [], deps = {}): Promise<{ nativeSessionId: string; displayTitle: string }[]> =>
    JSON.parse(await harness.run(["list", "--json", ...extra], deps));

  it("prints a one-line hint on stderr, never prompts, and still lists when there is no consent", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    expect(await json([], { listers: [lister] })).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
    expect(harness.stderr).toContain("mirante sync");
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("keeps the list hint, which names --no-sync, unchanged", async () => {
    await json([], { listers: [] });
    expect(harness.stderr).toBe("mirante: discovery is off until you consent. Run `mirante sync` to review and enable it, or pass --no-sync to hide this hint.\n");
  });

  it("stays quiet after a decline, with --no-sync, and in manual mode", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await harness.run(["config", "consent", "revoke"]);
    await json([], { listers: [lister] });
    expect(harness.stderr).toBe("");
    await fs.rm(harness.configFile);
    await json(["--no-sync"], { listers: [lister] });
    expect(harness.stderr).toBe("");
    await grant();
    await harness.run(["config", "sync-mode", "manual"]);
    await json([], { listers: [lister] });
    expect(harness.stderr).toBe("");
    expect(list).not.toHaveBeenCalled();
  });

  it("syncs first when consent is granted and the mode is auto, then lists discovered sessions", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered("s1", { nativeTitle: "Fix login" }), discovered("s2")]);
    const entries = await json([], { listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    expect(entries.map((entry) => entry.displayTitle).sort()).toEqual(["Fix login", "Untitled"]);
    expect(entries[0]).toMatchObject({ source: "discovered", missing: false, firstSeenAt: NOW, native: expect.objectContaining({ updatedAt: expect.any(String) }) });
    expect(harness.stderr).toBe("");
  });

  it("skips the sync with --no-sync and lists the cached catalog", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered("s1")]);
    expect(await json(["--no-sync"], { listers: [lister] })).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });

  it("falls back to the cached list with a one-line fixed warning, never the error message, when the lister fails", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister] });
    const broken = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: async (): Promise<ListResult> => { throw Object.assign(new Error(`${SENTINEL}\u001b[31m\nsecond line`), { code: "E_LISTING" }); } };
    const output = await harness.run(["list", "--json"], { listers: [broken] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(harness.stderr).toBe("mirante: sync skipped, claude-code listing failed (Error, code E_LISTING)\n");
    expect(output + harness.stderr).not.toContain(SENTINEL);
  });

  it("warns in one stderr line and keeps entries when a provider lists nothing after sessions were seen", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister] });
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([]).lister] });
    expect(JSON.parse(output)).toEqual([expect.objectContaining({ nativeSessionId: "s1", missing: false })]);
    expect(harness.stderr).toBe("mirante: sync warning, claude-code reported no sessions; existing entries were left unchanged\n");
  });

  it("falls back to the cached list when the lister times out", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister] });
    const hung = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: () => new Promise<ListResult>(() => undefined) };
    const entries = await json([], { listers: [hung], syncTimeoutMs: 20 });
    expect(entries).toHaveLength(1);
    expect(harness.stderr).toContain("timed out");
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
  });

  it("falls back to the cached list when the catalog is locked", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister] });
    await fs.writeFile(`${harness.catalogFile}.lock`, "owned by another writer");
    const entries = await json([], { listers: [fakeLister([discovered("s1"), discovered("s2")]).lister] });
    expect(entries.map((entry) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(harness.stderr).toContain("Catalog is locked");
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
  });

  it("falls back to the cached list when the config is invalid", async () => {
    await harness.run(["add", "--provider", "codex", "--session-id", "manual-1", "--project", ".", "--title", "By hand"]);
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, "not json");
    const entries = await json([], { listers: [fakeLister([discovered("s1")]).lister] });
    expect(entries.map((entry) => entry.nativeSessionId)).toEqual(["manual-1"]);
    expect(harness.stderr).toContain("invalid or unsupported config");
  });

  it("keeps stdout parseable under --json when a warning is printed", async () => {
    await grant();
    const broken = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: async (): Promise<ListResult> => { throw new Error("boom"); } };
    const output = await harness.run(["list", "--json"], { listers: [broken] });
    expect(JSON.parse(output)).toEqual([]);
    expect(harness.stderr).toContain("claude-code listing failed (Error)");
    expect(output).not.toContain("listing failed");
  });

  it("shows an untitled session as Untitled with its project directory and last activity date", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([discovered("s1", { projectPath: "/work/payments-api", nativeUpdatedAt: "2026-11-17T23:30:00.000Z" })]).lister] });
    const text = await harness.run(["list", "--no-sync"]);
    expect(text).toContain("[claude-code] Untitled (payments-api, 2026-11-17)");
    expect(text).toContain("source: discovered");
  });

  it("shows the native title, the user's title when set, and a missing marker", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([discovered("s1", { nativeTitle: "Native name" }), discovered("s2")]).lister] });
    expect(await harness.run(["list", "--no-sync"])).toContain('"Native name"');
    const [first] = await json(["--no-sync"]) as unknown as { id: string; nativeSessionId: string }[];
    await harness.run(["rename", first!.id, "My name"]);
    const afterRename = JSON.parse(await harness.run(["show", first!.id, "--json"]));
    expect(afterRename.displayTitle).toBe("My name");
    await harness.run(["list"], { listers: [fakeLister([discovered("s2")]).lister] });
    expect(await harness.run(["list", "--no-sync"])).toContain("(missing)");
    expect(JSON.parse(await harness.run(["list", "--no-sync", "--json"])).filter((entry: { missing: boolean }) => entry.missing)).toHaveLength(1);
  });

  it("sorts by native activity, newest first", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([
      discovered("old", { nativeUpdatedAt: "2026-01-01T00:00:00.000Z" }), discovered("new", { nativeUpdatedAt: "2026-10-01T00:00:00.000Z" }),
    ]).lister] });
    expect((await json(["--no-sync"])).map((entry) => entry.nativeSessionId)).toEqual(["new", "old"]);
  });

  it("does not let sync overwrite labels set by the user", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([discovered("s1", { nativeTitle: "First" })]).lister] });
    const [entry] = await json(["--no-sync"]) as unknown as { id: string }[];
    await harness.run(["rename", entry!.id, "Mine"]);
    await harness.run(["archive", entry!.id]);
    await harness.run(["list"], { listers: [fakeLister([discovered("s1", { nativeTitle: "Second" })]).lister] });
    const shown = JSON.parse(await harness.run(["show", entry!.id, "--json"]));
    expect(shown).toMatchObject({ title: "Mine", archived: true, displayTitle: "Mine", native: { title: "Second" } });
  });

  it("rejects an empty --config path", async () => {
    await expect(harness.run(["--config", "", "list"])).rejects.toThrow("Config path must not be empty");
  });
});

describe("mirante sync with several providers", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const COUNTS = "Synced: 1 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n";
  const codexSession = (id: string) => discovered(id, { provider: "codex" });
  const providers = async (): Promise<Record<string, unknown>> =>
    (await harness.readJson(harness.configFile) as { discovery: { providers: Record<string, unknown> } }).discovery.providers;
  const failing = (provider: "claude-code" | "codex", error: Error, cli: "found" | "not-found" = "found"): SessionLister =>
    ({ provider, detect: async () => ({ cli }), list: async () => { throw error; } });

  it("reports each provider with its CLI state, then the totals", async () => {
    await harness.run(["config", "consent", "grant"]);
    const claude = fakeLister([discovered("s1"), discovered("s2")]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync"], { listers: [claude.lister, codex.lister] });
    expect(output).toBe(`claude-code: CLI found, 2 sessions\ncodex: CLI found, 1 session\nSynced: 3 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n`);
    expect(harness.stderr).toBe("");
  });

  it("still lists Claude Code, and still asks, when its CLI is not found", async () => {
    const prompt = vi.fn(async () => "y");
    const { lister, list } = fakeLister([discovered("s1")], "not-found");
    const output = await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(output).toBe(`claude-code: CLI not found, 1 session\n${COUNTS}`);
    expect(prompt).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledOnce();
  });

  it("skips Codex without asking when its CLI is not found, and does not store an answer", async () => {
    const prompt = vi.fn(async () => "y");
    const claude = fakeLister([discovered("s1")]);
    const codex = fakeCodexLister([codexSession("c1")], "not-found");
    const output = await harness.run(["sync"], { listers: [claude.lister, codex.lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(output).toBe(`claude-code: CLI found, 1 session\ncodex: CLI not found, skipped\n${COUNTS}`);
    expect(prompt).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Claude Code"));
    expect(codex.list).not.toHaveBeenCalled();
    expect(Object.keys(await providers())).toEqual(["claude-code"]);
    expect(harness.stderr).not.toContain("codex program");
  });

  it("asks no provider question when the only provider is Codex and it is not found, still asks the inventory question, and writes the config file with no provider answer", async () => {
    const asked: string[] = [];
    const prompt = async (question: string): Promise<string> => { asked.push(question); return "n"; };
    const output = await harness.run(["sync"], { listers: [fakeCodexLister([], "not-found").lister], isInteractive: () => true, prompt });
    expect(output).toBe("codex: CLI not found, skipped\n");
    expect(asked).toEqual([INVENTORY_QUESTION]);
    expect(await harness.exists(harness.configFile)).toBe(true);
    expect(await providers()).toEqual({});
  });

  it("asks once per provider with that provider's own text and question, and stores each answer", async () => {
    const answers = ["y", "n"];
    const asked: string[] = [];
    const prompt = async (question: string): Promise<string> => { asked.push(question); return answers.shift() ?? ""; };
    const claude = fakeLister([discovered("s1")]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync"], { listers: [claude.lister, codex.lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(asked).toEqual([
      "Allow Mirante to read Claude Code session metadata? [y/N] ", "Allow Mirante to start the local codex program to list session metadata? [y/N] ",
    ]);
    for (const phrase of [
      "starts the local `codex` program", "app-server mode", "plugins switched off", "does not read conversation files itself",
      "housekeeping files in ~/.codex", "No prompt is sent and no model is called", "never saves the preview", "The title comes from Codex",
      "a title that repeats the first prompt is dropped", "session ID, project path, title, times, and git branch", harness.catalogFile, harness.configFile,
    ]) expect(harness.stderr).toContain(phrase);
    expect(await providers()).toEqual({ "claude-code": { consent: "granted", consentAt: NOW }, codex: { consent: "declined", consentAt: NOW } });
    expect(output).toBe(`claude-code: CLI found, 1 session\ncodex: CLI found, consent declined, skipped (enable with: mirante config consent grant codex)\n${COUNTS}`);
    expect(codex.list).not.toHaveBeenCalled();
  });

  it("names the version check that Home runs in the consent text of every provider", () => {
    for (const provider of ["claude-code", "codex", "opencode"] as const) {
      const program = provider === "claude-code" ? "claude" : provider;
      const text = consentText(provider, { catalogFile: "/c", configFile: "/f" });
      expect(text, `${provider} consent text`).toContain(`starts the local \`${program}\` program once with --version each time Mirante starts and when you press r`);
      expect(text, `${provider} consent text`).toContain("only for a provider you gave consent to");
    }
  });

  it("does not ask again about a stored decline, and --yes grants only providers without an answer", async () => {
    await harness.run(["config", "consent", "revoke", "codex"]);
    const prompt = vi.fn(async () => "y");
    const claude = fakeLister([discovered("s1")]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync", "--yes"], { listers: [claude.lister, codex.lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(prompt).not.toHaveBeenCalled();
    expect(output).toContain("codex: CLI found, consent declined, skipped (enable with: mirante config consent grant codex)\n");
    expect(codex.list).not.toHaveBeenCalled();
    expect(await providers()).toMatchObject({ "claude-code": { consent: "granted" }, codex: { consent: "declined" } });
  });

  it("--yes grants every available provider that has no answer", async () => {
    const claude = fakeLister([discovered("s1")]);
    const codex = fakeCodexLister([codexSession("c1")]);
    await harness.run(["sync", "--yes"], { listers: [claude.lister, codex.lister] });
    expect(await providers()).toMatchObject({ "claude-code": { consent: "granted" }, codex: { consent: "granted" } });
    expect(codex.list).toHaveBeenCalledOnce();
  });

  it("without a terminal or --yes, syncs the granted providers and says which were skipped", async () => {
    await harness.run(["config", "consent", "grant", "claude-code"]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister, codex.lister] });
    expect(output).toBe(`claude-code: CLI found, 1 session\ncodex: CLI found, no consent yet, skipped\n${COUNTS}`);
    expect(codex.list).not.toHaveBeenCalled();
    expect(await providers()).not.toHaveProperty("codex");
  });

  it("without a terminal or --yes, and with nothing granted, reports, does nothing, and fails", async () => {
    const codex = fakeCodexLister([codexSession("c1")]);
    await expect(harness.run(["sync"], { listers: [codex.lister] })).rejects.toThrow("not a terminal");
    expect(harness.stdout).toBe("codex: CLI found, no consent yet, skipped\n");
    expect(codex.list).not.toHaveBeenCalled();
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("reports a failed listing with the fixed error text only, and still fails the command", async () => {
    await harness.run(["config", "consent", "grant"]);
    const error = Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" });
    const failure = await harness.run(["sync"], { listers: [fakeLister([discovered("s1")]).lister, failing("codex", error)] }).then(() => new Error("did not fail"), (caught: unknown) => caught as Error);
    expect(harness.stdout).toBe(`claude-code: CLI found, 1 session\ncodex: CLI found, listing failed (RangeError, code E_LISTING)\n${COUNTS}`);
    expect(failure.message).toBe("codex listing failed (RangeError, code E_LISTING)");
    expect(harness.stdout + harness.stderr + failure.message).not.toContain(SENTINEL);
  });

  it("treats a CLI that disappears after detection as not installed: not a failure, entries kept", async () => {
    await harness.run(["config", "consent", "grant"]);
    await harness.run(["sync"], { listers: [fakeCodexLister([codexSession("c1")]).lister] });
    const output = await harness.run(["sync"], { listers: [failing("codex", new ProviderUnavailableError())] });
    expect(output).toBe("codex: CLI not found, skipped\n");
    const entry = JSON.parse(await harness.run(["list", "--json", "--no-sync"]))[0];
    expect(entry).toMatchObject({ nativeSessionId: "c1", missing: false });
  });

  it("reports a provider whose detection throws as not found", async () => {
    const odd: SessionLister = { ...fakeCodexLister([]).lister, detect: async () => { throw new Error(SENTINEL); } };
    const output = await harness.run(["sync", "--yes"], { listers: [odd] });
    expect(output).toBe("codex: CLI not found, skipped\n");
    expect(output + harness.stderr).not.toContain(SENTINEL);
  });

  describe("--json", () => {
    const parse = (): { providers: { provider: string; cli: string; status: string; sessions?: number; detail?: string }[]; counts: Record<string, number>; warnings: string[] } => JSON.parse(harness.stdout);

    it("prints one JSON object with the provider report and the counts, and nothing else on stdout", async () => {
      await harness.run(["config", "consent", "grant", "claude-code"]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered("s1")]).lister, fakeCodexLister([]).lister] });
      expect(parse()).toEqual({
        providers: [{ provider: "claude-code", cli: "found", status: "synced", sessions: 1 }, { provider: "codex", cli: "found", status: "no-consent" }],
        counts: { added: 1, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 },
        warnings: [],
      });
    });

    it("uses the statuses synced, not-installed, declined, no-consent, and failed", async () => {
      await harness.run(["config", "consent", "grant", "claude-code"]);
      await harness.run(["config", "consent", "revoke", "codex"]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister, fakeCodexLister([], "not-found").lister] });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 0 }, { provider: "codex", cli: "not-found", status: "not-installed" }]);
      await harness.run(["sync", "--json"], { listers: [failing("claude-code", new Error("x"), "not-found"), fakeCodexLister([]).lister] }).catch(() => undefined);
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "not-found", status: "failed", detail: "Error" }, { provider: "codex", cli: "found", status: "declined" }]);
    });

    it("keeps stdout parseable when consent is asked and warnings are printed, which both go to stderr", async () => {
      const prompt = vi.fn(async () => "y");
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered("s1")]).lister], isInteractive: () => true, prompt });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 1 }]);
      expect(harness.stderr).toContain("Mirante can find your existing sessions");
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister] });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 0 }]);
      expect(harness.stderr).toContain("reported no sessions");
    });

    it("still prints the report, then fails, when nothing can be asked", async () => {
      await expect(harness.run(["sync", "--json"], { listers: [fakeLister([]).lister] })).rejects.toThrow("not a terminal");
      expect(parse()).toEqual({
        providers: [{ provider: "claude-code", cli: "found", status: "no-consent" }],
        counts: { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 },
        warnings: [],
      });
    });

    it("gives a failed provider its fixed detail text, and no other provider a detail", async () => {
      await harness.run(["config", "consent", "grant"]);
      const broken = failing("codex", Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" }));
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered("s1")]).lister, broken] }).catch(() => undefined);
      expect(parse().providers).toEqual([
        { provider: "claude-code", cli: "found", status: "synced", sessions: 1 },
        { provider: "codex", cli: "found", status: "failed", detail: "RangeError, code E_LISTING" },
      ]);
      expect(harness.stdout).not.toContain(SENTINEL);
    });

    it("lists the fixed warning texts, the same ones that go to stderr, and keeps stdout parseable", async () => {
      await harness.run(["config", "consent", "grant"]);
      const partial: SessionLister = { ...fakeCodexLister([]).lister, list: async () => ({ sessions: [codexSession("c1")], skipped: 0, complete: false }) };
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister, partial] });
      const warning = "codex returned more sessions than Mirante reads; missing sessions were not checked";
      expect(parse().warnings).toEqual([warning]);
      expect(harness.stderr).toBe(`mirante: ${warning}\n`);
    });
  });

  describe("detection", () => {
    it("counts a detection that takes longer than the limit as not found, in sync", async () => {
      const hung: SessionLister = { ...fakeCodexLister([]).lister, detect: () => new Promise(() => undefined) };
      const output = await harness.run(["sync", "--yes"], { listers: [hung], detectTimeoutMs: 20 });
      expect(output).toBe("codex: CLI not found, skipped\n");
    });

    it("uses a 2 second limit when none is injected", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const hung: SessionLister = { ...fakeCodexLister([]).lister, detect: () => new Promise(() => undefined) };
        let output: string | undefined;
        const run = harness.run(["sync", "--yes"], { listers: [hung] }).then((text) => { output = text; });
        await vi.advanceTimersByTimeAsync(1999);
        expect(output).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        await run;
        expect(output).toBe("codex: CLI not found, skipped\n");
      } finally {
        vi.useRealTimers();
      }
    });
  });
});

describe("mirante list with several providers", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  it("lists only granted providers and never prints the detection report", async () => {
    await harness.run(["config", "consent", "grant", "claude-code"]);
    const claude = fakeLister([discovered("s1")]);
    const codex = fakeCodexLister([discovered("c1", { provider: "codex" })]);
    const output = await harness.run(["list", "--json"], { listers: [claude.lister, codex.lister] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("silently skips a granted Codex whose CLI is not found, and lists the rest", async () => {
    await harness.run(["config", "consent", "grant"]);
    const codex = fakeCodexLister([discovered("c1", { provider: "codex" })], "not-found");
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([discovered("s1")], "not-found").lister, codex.lister] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("does not run detection for a provider that does not need its CLI", async () => {
    await harness.run(["config", "consent", "grant"]);
    const claude = fakeLister([discovered("s1")]);
    const detect = vi.fn(async () => ({ cli: "found" as const }));
    const codex = fakeCodexLister([discovered("c1", { provider: "codex" })]);
    await harness.run(["list", "--json"], { listers: [{ ...claude.lister, detect }, codex.lister] });
    expect(detect).not.toHaveBeenCalled();
    expect(claude.list).toHaveBeenCalledOnce();
    expect(codex.list).toHaveBeenCalledOnce();
  });

  it("does not detect a provider that has no consent, even when it needs its CLI", async () => {
    await harness.run(["config", "consent", "grant", "claude-code"]);
    const detect = vi.fn(async () => ({ cli: "found" as const }));
    const codex = fakeCodexLister([]);
    await harness.run(["list", "--json"], { listers: [fakeLister([]).lister, { ...codex.lister, detect }] });
    expect(detect).not.toHaveBeenCalled();
  });

  it.each([
    ["takes longer than the limit", () => new Promise<never>(() => undefined)],
    ["throws", async () => { throw new Error(SENTINEL); }],
  ])("treats a Codex detection that %s as not found: skipped silently, listing continues", async (_name, detect) => {
    await harness.run(["config", "consent", "grant"]);
    const codex = fakeCodexLister([discovered("c1", { provider: "codex" })]);
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([discovered("s1")]).lister, { ...codex.lister, detect }], detectTimeoutMs: 20 });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("is quiet when a granted Codex disappears between detection and start", async () => {
    await harness.run(["config", "consent", "grant"]);
    const gone: SessionLister = { provider: "codex", needsCli: true, detect: async () => ({ cli: "found" }), list: async () => { throw new ProviderUnavailableError(); } };
    await harness.run(["list", "--json"], { listers: [gone] });
    expect(harness.stderr).toBe("");
  });

  it("shows the hint only when no provider has a stored answer", async () => {
    const listers = [fakeLister([]).lister];
    await harness.run(["list", "--json"], { listers });
    expect(harness.stderr).toContain("mirante sync");
    harness.stderr = "";
    await harness.run(["config", "consent", "revoke", "codex"]);
    await harness.run(["list", "--json"], { listers });
    expect(harness.stderr).toBe("");
  });
});

describe("mirante sync and list with OpenCode", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const COUNTS = "Synced: 1 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n";
  const opencodeSession = (id: string) => discovered(id, { provider: "opencode", projectPath: harness.project, nativeTitle: "From OpenCode", nativeCreatedAt: "2026-11-17T09:00:00.000Z" });
  const providersOf = async (): Promise<Record<string, unknown>> =>
    (await harness.readJson(harness.configFile) as { discovery: { providers: Record<string, unknown> } }).discovery.providers;

  it("asks its own question with its own text, lists only after a yes, and stores the answer", async () => {
    const asked: string[] = [];
    const prompt = async (question: string): Promise<string> => { asked.push(question); return "y"; };
    const opencode = fakeOpencodeLister([opencodeSession("ses_1")]);
    const output = await harness.run(["sync"], { listers: [opencode.lister], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(asked).toEqual(["Allow Mirante to start the local opencode program to list session metadata? [y/N] "]);
    for (const phrase of [
      "starts the local `opencode` program, first once with --version", "any `opencode` found on your PATH is started for this check", "starts it again with --standalone", "before Mirante opens an OpenCode session", "private server that ends with the command", "never starts its background service",
      "Mirante itself opens no port", "does not read conversation files itself", "OpenCode may create or update its own database and log files",
      "upgrade its database to the 2.x format", "No prompt is sent and no model is called", "session ID, project path, title, and times",
      "The title comes from OpenCode", "can be generated from the conversation", "cannot compare it with the first prompt",
      "(the terminal, run, ACP, SDK)", "Archived sessions and child (subagent) sessions are not imported", harness.catalogFile, harness.configFile,
    ]) expect(harness.stderr).toContain(phrase);
    expect(await providersOf()).toEqual({ opencode: { consent: "granted", consentAt: NOW } });
    expect(output).toBe(`opencode: CLI found, 1 session\n${COUNTS}`);
  });

  it("lists nothing without consent, and a declined answer is kept", async () => {
    const opencode = fakeOpencodeLister([opencodeSession("ses_1")]);
    await expect(harness.run(["sync"], { listers: [opencode.lister] })).rejects.toThrow("not a terminal");
    expect(opencode.list).not.toHaveBeenCalled();
    const answered = await harness.run(["sync"], { listers: [opencode.lister], isInteractive: () => true, prompt: async () => "n" });
    expect(answered).toBe("opencode: CLI found, consent declined, skipped (enable with: mirante config consent grant opencode)\n");
    expect(opencode.list).not.toHaveBeenCalled();
  });

  it("skips a missing opencode with no provider question and nothing on stderr, when the inventory answer is already stored", async () => {
    const prompt = vi.fn(async () => "y");
    const opencode = fakeOpencodeLister([], "not-found");
    await harness.run(["config", "inventory-consent", "revoke"]); // Answered already, so the one overall question is not asked either.
    expect(await harness.run(["sync"], { listers: [opencode.lister], isInteractive: () => true, prompt })).toBe("opencode: CLI not found, skipped\n");
    expect(prompt).not.toHaveBeenCalled();
    expect(opencode.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("stores what it lists, and the entry survives the round trip through list --provider opencode", async () => {
    await harness.run(["config", "consent", "grant", "opencode"]);
    await harness.run(["sync"], { listers: [fakeOpencodeLister([opencodeSession("ses_1")]).lister] });
    const listed = JSON.parse(await harness.run(["list", "--no-sync", "--provider", "opencode", "--json"])) as { provider: string; nativeSessionId: string; source: string; native: Record<string, unknown> }[];
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ provider: "opencode", nativeSessionId: "ses_1", source: "discovered" });
    expect(listed[0]?.native).toEqual({ title: "From OpenCode", createdAt: "2026-11-17T09:00:00.000Z", updatedAt: "2026-11-17T10:00:00.000Z" });
    expect(await harness.run(["list", "--no-sync", "--provider", "codex", "--json"])).toBe("[]\n");
  });

  it("adds a session by hand with --provider opencode, and says which providers are valid when the name is wrong", async () => {
    await harness.run(["add", "--provider", "opencode", "--session-id", "ses_x", "--project", ".", "--title", "By hand"]);
    expect(harness.stdout).toContain("[opencode]");
    await expect(harness.run(["add", "--provider", "gemini", "--session-id", "s", "--project", ".", "--title", "t"])).rejects.toThrow("opencode");
  });

  it("gives one fixed notice for a version 1, on stdout in the report, without a failure or a non-zero exit", async () => {
    await harness.run(["config", "consent", "grant", "opencode"]);
    const output = await harness.run(["sync"], { listers: [oldOpencodeLister().lister] });
    expect(output).toBe("opencode: CLI found, skipped (OpenCode 2.0 or newer is needed)\n");
    expect(harness.stderr).toBe("");
  });

  it("reports a version 1 in --json as the status unsupported with the fixed text", async () => {
    await harness.run(["config", "consent", "grant", "opencode"]);
    await harness.run(["sync", "--json"], { listers: [oldOpencodeLister().lister] });
    expect(JSON.parse(harness.stdout)).toEqual({
      providers: [{ provider: "opencode", cli: "found", status: "unsupported", detail: "OpenCode 2.0 or newer is needed" }],
      counts: { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 }, warnings: [],
    });
  });

  it("leaves existing OpenCode entries alone when the program is a version 1", async () => {
    await harness.run(["config", "consent", "grant", "opencode"]);
    await harness.run(["sync"], { listers: [fakeOpencodeLister([opencodeSession("ses_1")]).lister] });
    await harness.run(["sync"], { listers: [oldOpencodeLister().lister] });
    expect(JSON.parse(await harness.run(["list", "--no-sync", "--json"]))[0]).toMatchObject({ nativeSessionId: "ses_1", missing: false });
  });

  it("says the same fixed notice once before list, on stderr, and never as a failure", async () => {
    await harness.run(["config", "consent", "grant", "opencode"]);
    await harness.run(["list", "--json"], { listers: [oldOpencodeLister().lister] });
    expect(harness.stderr).toBe("mirante: OpenCode 2.0 or newer is needed\n");
  });

  it("reports a failing OpenCode listing with the error name and code only", async () => {
    const broken: SessionLister = { ...fakeOpencodeLister([]).lister, list: async () => { throw Object.assign(new Error(SENTINEL), { name: "OpencodeError", code: "E_PROTOCOL" }); } };
    await harness.run(["config", "consent", "grant", "opencode"]);
    await expect(harness.run(["sync"], { listers: [broken] })).rejects.toThrow("opencode listing failed (OpencodeError, code E_PROTOCOL)");
    expect(harness.stdout + harness.stderr).not.toContain(SENTINEL);
  });
});

describe("mirante sync, the inventory consent", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => { await harness.teardown(); });

  const stored = async (): Promise<unknown> => (await harness.readJson(harness.configFile) as { inventory?: unknown }).inventory;
  const lister = (): SessionLister => fakeLister([]).lister;

  it("asks once, on a terminal, after the provider questions, with the fixed text, and stores a yes with its time", async () => {
    const asked: string[] = [];
    const prompt = async (question: string): Promise<string> => { asked.push(question); return "y"; };
    await harness.run(["sync"], { listers: [lister()], isInteractive: () => true, prompt });
    expect(asked).toEqual(["Allow Mirante to read Claude Code session metadata? [y/N] ", INVENTORY_QUESTION]);
    for (const phrase of [
      "Show the MCP servers of Claude Code and Codex?", "~/.claude.json and ~/.codex/config.toml each time the MCP servers screen opens",
      "It takes only server names and types. It never shows or stores commands, URLs, or secrets, and never changes those files.",
      "Change later with: mirante config inventory-consent grant | revoke",
    ]) expect(harness.stderr, phrase).toContain(phrase);
    expect(INVENTORY_QUESTION).toBe("Allow? [y/N] ");
    expect(await stored()).toEqual({ consent: "granted", consentAt: NOW });
  });

  it("stores a no as declined", async () => {
    await harness.run(["sync"], { listers: [lister()], isInteractive: () => true, prompt: async () => "n" });
    expect(await stored()).toEqual({ consent: "declined", consentAt: NOW });
  });

  it.each(["granted", "declined"] as const)("does not ask again once the answer is %s, however it was stored", async (answer) => {
    await harness.run(["config", "inventory-consent", answer === "granted" ? "grant" : "revoke"]);
    const prompt = vi.fn(async () => "n");
    await harness.run(["sync"], { listers: [lister()], isInteractive: () => true, prompt: skipInventory(prompt) });
    expect(harness.stderr).not.toContain("~/.claude.json");
    expect(await stored()).toMatchObject({ consent: answer });
  });

  it("asks nothing without a terminal, and --yes does not answer it: it grants providers only", async () => {
    await harness.run(["sync", "--yes"], { listers: [lister()] });
    expect(await stored()).toBeUndefined();
    expect(harness.stderr).not.toContain("~/.claude.json");
  });

  it("still asks on a terminal with --yes, because --yes covers the providers only", async () => {
    const asked: string[] = [];
    await harness.run(["sync", "--yes"], { listers: [lister()], isInteractive: () => true, prompt: async (question) => { asked.push(question); return "n"; } });
    expect(asked).toEqual([INVENTORY_QUESTION]);
  });

  it("keeps stdout parseable with --json while it asks: the text and the question go to stderr", async () => {
    await harness.run(["sync", "--json", "--yes"], { listers: [lister()], isInteractive: () => true, prompt: async () => "y" });
    expect(JSON.parse(harness.stdout)).toHaveProperty("providers");
    expect(harness.stderr).toContain("~/.claude.json");
  });
});
