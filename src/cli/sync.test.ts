import fs from "node:fs/promises";
import path from "node:path";
import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, discovered, fakeCodexLister, fakeLister, fakeOpencodeLister, NOW, oldOpencodeLister } from "../../test/cli-harness.js";
import { NOT_SET_UP, NOTHING_TO_SYNC } from "./sync.js";
import { ProviderUnavailableError } from "../providers/types.js";
import type { ListResult, SessionLister } from "../providers/types.js";
import { fakeId } from "../../test/native-ids.js";

const SENTINEL = "SENTINEL fix my secret login flow";

describe("jarbas sync", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const entries = async (): Promise<{ nativeSessionId: string; source: string }[]> =>
    (await harness.readJson(harness.catalogFile) as { entries: { nativeSessionId: string; source: string }[] }).entries;

  it("says one fixed line and fails when the setup was never saved, before listing or writing anything", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow(NOT_SET_UP);
    expect(NOT_SET_UP).toContain("jarbas");
    expect(list).not.toHaveBeenCalled();
    expect(harness.stdout + harness.stderr).toBe("");
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
  });

  it("asks nothing, syncs the checked CLI, and prints counts only", async () => {
    await harness.enable(["claude-code"]);
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { nativeTitle: "Secret-looking title" }), discovered(fakeId("s2"), { projectPath: "/tmp/scratch" })]);
    const output = await harness.run(["sync"], { listers: [lister], tempRoots: undefined });
    expect(output).toBe("claude-code: CLI found, 2 sessions\nSynced: 1 added, 0 updated, 0 marked missing, 0 skipped, 1 filtered out.\n");
    expect(harness.stderr).toBe("");
    expect(list).toHaveBeenCalledOnce();
    expect((await entries()).map((entry) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
  });

  it.each([
    ["a CLI but not Read sessions", ["claude-code"], []],
    ["Read sessions but no CLI", [], ["sync"]],
    ["nothing", [], []],
  ] as const)("fails with one fixed line, listing nothing, when the setup has %s checked", async (_name, clis, features) => {
    await harness.enable([...clis], [...features]);
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow(NOTHING_TO_SYNC);
    expect(list).not.toHaveBeenCalled();
    expect(harness.stdout).toBe("claude-code: CLI found, off in the setup, skipped (turn on with: jarbas config cli claude-code on)\n");
  });

  it("prints the JSON report first, every CLI `off`, and then fails, when there is nothing to sync", async () => {
    await harness.enable([], ["sync"]);
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    await expect(harness.run(["sync", "--json"], { listers: [lister] })).rejects.toThrow(NOTHING_TO_SYNC);
    expect(JSON.parse(harness.stdout)).toEqual({
      providers: [{ provider: "claude-code", cli: "found", status: "off" }],
      counts: { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 }, warnings: [],
    });
    expect(list).not.toHaveBeenCalled();
  });

  it("applies the include and exclude filters from the config", async () => {
    await harness.enable(["claude-code"]);
    await harness.run(["config", "exclude", "add", "/work/secret"]);
    const { lister } = fakeLister([discovered(fakeId("a"), { projectPath: "/work/app" }), discovered(fakeId("b"), { projectPath: "/work/secret/x" })]);
    expect(await harness.run(["sync"], { listers: [lister] })).toContain("1 added, 0 updated, 0 marked missing, 0 skipped, 1 filtered out");
  });

  it("a second sync with nothing new reports zeros and leaves the catalog bytes alone", async () => {
    const { lister } = fakeLister([discovered(fakeId("s1"))]);
    await harness.enable(["claude-code"]);
    await harness.run(["sync"], { listers: [lister] });
    const before = await fs.readFile(harness.catalogFile, "utf8");
    expect(await harness.run(["sync"], { listers: [lister] })).toBe("claude-code: CLI found, 1 session\nSynced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("fails with a fixed message and the error name and code, and never prints the provider's error message", async () => {
    const lister = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: async (): Promise<ListResult> => { throw Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" }); } };
    await harness.enable(["claude-code"]);
    const failure = await harness.run(["sync"], { listers: [lister] }).then(() => new Error("did not fail"), (error: unknown) => error as Error);
    expect(failure.message).toBe("claude-code listing failed (RangeError, code E_LISTING)");
    expect(harness.stdout + harness.stderr + failure.message).not.toContain(SENTINEL);
  });

  it("warns on stderr, reports zero changes, and does not fail when a provider lists nothing but the catalog has seen entries", async () => {
    await harness.enable(["claude-code"]);
    await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    const before = await fs.readFile(harness.catalogFile, "utf8");
    harness.stderr = "";
    const output = await harness.run(["sync"], { listers: [fakeLister([]).lister] });
    expect(output).toBe("claude-code: CLI found, 0 sessions\nSynced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
    expect(harness.stderr).toBe("jarbas: claude-code reported no sessions; existing entries were left unchanged\n");
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("rejects a config path with a terminal control character before anything is shown or written", async () => {
    await expect(harness.run(["--config", "bad\u001b[31m.json", "sync"], { listers: [fakeLister([]).lister] })).rejects.toThrow("control characters are not allowed");
    expect(harness.stderr).not.toContain("\u001b");
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
  });

  it("fails when the catalog is locked and changes would be written", async () => {
    await fs.mkdir(path.dirname(harness.catalogFile), { recursive: true });
    await fs.writeFile(`${harness.catalogFile}.lock`, "owned by another writer");
    await harness.enable(["claude-code"]);
    await expect(harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] })).rejects.toThrow("Catalog is locked");
  });

  it("uses an explicit --catalog and --config, and the config does not follow --catalog", async () => {
    const { lister } = fakeLister([discovered(fakeId("s1"))]);
    await harness.run(["--config", "cfg/config.json", "config", "cli", "claude-code", "on"]);
    await harness.run(["--config", "cfg/config.json", "config", "feature", "sync", "on"]);
    await harness.run(["--catalog", "elsewhere/catalog.json", "--config", "cfg/config.json", "sync"], { listers: [lister] });
    expect(await harness.exists(path.join(harness.project, "elsewhere", "catalog.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.project, "cfg", "config.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
    await harness.enable(["claude-code"]);
    await harness.run(["--catalog", "third/catalog.json", "sync"], { listers: [lister] });
    expect(await harness.exists(path.join(harness.project, "third", "catalog.json"))).toBe(true);
    expect(await harness.exists(path.join(harness.home, ".jarbas", "catalog.json"))).toBe(false);
  });
});

describe("jarbas list with discovery", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const grant = async (): Promise<void> => { await harness.enable(["claude-code"]); };
  const json = async (extra: string[] = [], deps = {}): Promise<{ nativeSessionId: string; displayTitle: string }[]> =>
    JSON.parse(await harness.run(["list", "--json", ...extra], deps));

  it("prints a one-line hint on stderr, never asks anything, and still lists when the setup was never saved", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    expect(await json([], { listers: [lister] })).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
    expect(harness.stderr).toContain("Run `jarbas` to set it up");
    expect(await harness.exists(path.join(harness.home, ".jarbas"))).toBe(false);
  });

  it("keeps the list hint, which names --no-sync, unchanged", async () => {
    await json([], { listers: [] });
    expect(harness.stderr).toBe("jarbas: Jarbas is not set up, so nothing was synced. Run `jarbas` to set it up, or pass --no-sync to hide this hint.\n");
  });

  it("stays quiet once the setup is saved even with nothing to sync, with --no-sync, and in manual mode", async () => {
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    await harness.enable([]);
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

  it("syncs first when the CLI and Read sessions are checked and the mode is auto, then lists discovered sessions", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered(fakeId("s1"), { nativeTitle: "Fix login" }), discovered(fakeId("s2"))]);
    const entries = await json([], { listers: [lister] });
    expect(list).toHaveBeenCalledOnce();
    expect(entries.map((entry) => entry.displayTitle).sort()).toEqual(["Fix login", "Untitled"]);
    expect(entries[0]).toMatchObject({ source: "discovered", missing: false, firstSeenAt: NOW, native: expect.objectContaining({ updatedAt: expect.any(String) }) });
    expect(harness.stderr).toBe("");
  });

  it("skips the sync with --no-sync and lists the cached catalog", async () => {
    await grant();
    const { lister, list } = fakeLister([discovered(fakeId("s1"))]);
    expect(await json(["--no-sync"], { listers: [lister] })).toEqual([]);
    expect(list).not.toHaveBeenCalled();
  });

  it("falls back to the cached list with a one-line fixed warning, never the error message, when the lister fails", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    const broken = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: async (): Promise<ListResult> => { throw Object.assign(new Error(`${SENTINEL}\u001b[31m\nsecond line`), { code: "E_LISTING" }); } };
    const output = await harness.run(["list", "--json"], { listers: [broken] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
    expect(harness.stderr).toBe("jarbas: sync skipped, claude-code listing failed (Error, code E_LISTING)\n");
    expect(output + harness.stderr).not.toContain(SENTINEL);
  });

  it("warns in one stderr line and keeps entries when a provider lists nothing after sessions were seen", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([]).lister] });
    expect(JSON.parse(output)).toEqual([expect.objectContaining({ nativeSessionId: fakeId("s1"), missing: false })]);
    expect(harness.stderr).toBe("jarbas: sync warning, claude-code reported no sessions; existing entries were left unchanged\n");
  });

  it("falls back to the cached list when the lister times out", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    const hung = { provider: "claude-code" as const, detect: async () => ({ cli: "found" as const }), list: () => new Promise<ListResult>(() => undefined) };
    const entries = await json([], { listers: [hung], syncTimeoutMs: 20 });
    expect(entries).toHaveLength(1);
    expect(harness.stderr).toContain("timed out");
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
  });

  it("falls back to the cached list when the catalog is locked", async () => {
    await grant();
    await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    await fs.writeFile(`${harness.catalogFile}.lock`, "owned by another writer");
    const entries = await json([], { listers: [fakeLister([discovered(fakeId("s1")), discovered(fakeId("s2"))]).lister] });
    expect(entries.map((entry) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
    expect(harness.stderr).toContain("Catalog is locked");
    expect(harness.stderr.trim().split("\n")).toHaveLength(1);
  });

  it("falls back to the cached list when the config is invalid", async () => {
    await harness.run(["add", "--provider", "codex", "--session-id", fakeId("manual-1", "codex"), "--project", ".", "--title", "By hand"]);
    await fs.mkdir(path.dirname(harness.configFile), { recursive: true });
    await fs.writeFile(harness.configFile, "not json");
    const entries = await json([], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
    expect(entries.map((entry) => entry.nativeSessionId)).toEqual([fakeId("manual-1")]);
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
    await harness.run(["list"], { listers: [fakeLister([discovered(fakeId("s1"), { projectPath: "/work/payments-api", nativeUpdatedAt: "2026-11-17T23:30:00.000Z" })]).lister] });
    const text = await harness.run(["list", "--no-sync"]);
    expect(text).toContain("[claude-code] Untitled (payments-api, 2026-11-17)");
    expect(text).toContain("source: discovered");
  });

  it("shows the native title, the user's title when set, and a missing marker", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([discovered(fakeId("s1"), { nativeTitle: "Native name" }), discovered(fakeId("s2"))]).lister] });
    expect(await harness.run(["list", "--no-sync"])).toContain('"Native name"');
    const [first] = await json(["--no-sync"]) as unknown as { id: string; nativeSessionId: string }[];
    await harness.run(["rename", first!.id, "My name"]);
    const afterRename = JSON.parse(await harness.run(["show", first!.id, "--json"]));
    expect(afterRename.displayTitle).toBe("My name");
    await harness.run(["list"], { listers: [fakeLister([discovered(fakeId("s2"))]).lister] });
    expect(await harness.run(["list", "--no-sync"])).toContain("(missing)");
    expect(JSON.parse(await harness.run(["list", "--no-sync", "--json"])).filter((entry: { missing: boolean }) => entry.missing)).toHaveLength(1);
  });

  it("sorts by native activity, newest first", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([
      discovered(fakeId("old"), { nativeUpdatedAt: "2026-01-01T00:00:00.000Z" }), discovered(fakeId("new"), { nativeUpdatedAt: "2026-10-01T00:00:00.000Z" }),
    ]).lister] });
    expect((await json(["--no-sync"])).map((entry) => entry.nativeSessionId)).toEqual([fakeId("new"), fakeId("old")]);
  });

  it("does not let sync overwrite labels set by the user", async () => {
    await grant();
    await harness.run(["list"], { listers: [fakeLister([discovered(fakeId("s1"), { nativeTitle: "First" })]).lister] });
    const [entry] = await json(["--no-sync"]) as unknown as { id: string }[];
    await harness.run(["rename", entry!.id, "Mine"]);
    await harness.run(["archive", entry!.id]);
    await harness.run(["list"], { listers: [fakeLister([discovered(fakeId("s1"), { nativeTitle: "Second" })]).lister] });
    const shown = JSON.parse(await harness.run(["show", entry!.id, "--json"]));
    expect(shown).toMatchObject({ title: "Mine", archived: true, displayTitle: "Mine", native: { title: "Second" } });
  });

  it("rejects an empty --config path", async () => {
    await expect(harness.run(["--config", "", "list"])).rejects.toThrow("Config path must not be empty");
  });
});

describe("jarbas sync with several providers", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const COUNTS = "Synced: 1 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n";
  const codexSession = (id: string) => discovered(fakeId(id), { provider: "codex" });
  const failing = (provider: "claude-code" | "codex", error: Error, cli: "found" | "not-found" = "found"): SessionLister =>
    ({ provider, detect: async () => ({ cli }), list: async () => { throw error; } });

  it("reports each provider with its CLI state, then the totals", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const claude = fakeLister([discovered(fakeId("s1")), discovered(fakeId("s2"))]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync"], { listers: [claude.lister, codex.lister] });
    expect(output).toBe(`claude-code: CLI found, 2 sessions\ncodex: CLI found, 1 session\nSynced: 3 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n`);
    expect(harness.stderr).toBe("");
  });

  it("still lists a checked Claude Code when its CLI is not found, because the SDK reads the files", async () => {
    await harness.enable(["claude-code"]);
    const { lister, list } = fakeLister([discovered(fakeId("s1"))], "not-found");
    const output = await harness.run(["sync"], { listers: [lister] });
    expect(output).toBe(`claude-code: CLI not found, 1 session\n${COUNTS}`);
    expect(list).toHaveBeenCalledOnce();
  });

  it("skips a checked Codex whose CLI is not found, without a failure", async () => {
    await harness.enable(["claude-code", "codex"]);
    const claude = fakeLister([discovered(fakeId("s1"))]);
    const codex = fakeCodexLister([codexSession("c1")], "not-found");
    const output = await harness.run(["sync"], { listers: [claude.lister, codex.lister] });
    expect(output).toBe(`claude-code: CLI found, 1 session\ncodex: CLI not found, skipped\n${COUNTS}`);
    expect(codex.list).not.toHaveBeenCalled();
  });

  it("lists only a CLI that is checked: an unchecked one is reported as off with the command that turns it on, and never listed", async () => {
    await harness.enable(["claude-code"]);
    const codex = fakeCodexLister([codexSession("c1")]);
    const output = await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister, codex.lister] });
    expect(output).toBe(`claude-code: CLI found, 1 session\ncodex: CLI found, off in the setup, skipped (turn on with: jarbas config cli codex on)\n${COUNTS}`);
    expect(codex.list).not.toHaveBeenCalled();
  });

  it("lists nothing when Read sessions is off, even for a checked CLI: the two checks are both needed", async () => {
    await harness.enable(["claude-code", "codex"], ["mcp"]);
    const claude = fakeLister([discovered(fakeId("s1"))]);
    await expect(harness.run(["sync"], { listers: [claude.lister] })).rejects.toThrow(NOTHING_TO_SYNC);
    expect(claude.list).not.toHaveBeenCalled();
  });

  it("reports a failed listing with the fixed error text only, and still fails the command", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const error = Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" });
    const failure = await harness.run(["sync"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister, failing("codex", error)] }).then(() => new Error("did not fail"), (caught: unknown) => caught as Error);
    expect(harness.stdout).toBe(`claude-code: CLI found, 1 session\ncodex: CLI found, listing failed (RangeError, code E_LISTING)\n${COUNTS}`);
    expect(failure.message).toBe("codex listing failed (RangeError, code E_LISTING)");
    expect(harness.stdout + harness.stderr + failure.message).not.toContain(SENTINEL);
  });

  it("treats a CLI that disappears after detection as not installed: not a failure, entries kept", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    await harness.run(["sync"], { listers: [fakeCodexLister([codexSession("c1")]).lister] });
    const output = await harness.run(["sync"], { listers: [failing("codex", new ProviderUnavailableError())] });
    expect(output).toBe("codex: CLI not found, skipped\n");
    const entry = JSON.parse(await harness.run(["list", "--json", "--no-sync"]))[0];
    expect(entry).toMatchObject({ nativeSessionId: fakeId("c1"), missing: false });
  });

  it("reports a provider whose detection throws as not found", async () => {
    const odd: SessionLister = { ...fakeCodexLister([]).lister, detect: async () => { throw new Error(SENTINEL); } };
    await harness.enable(["codex"]);
    const output = await harness.run(["sync"], { listers: [odd] });
    expect(output).toBe("codex: CLI not found, skipped\n");
    expect(output + harness.stderr).not.toContain(SENTINEL);
  });

  describe("--json", () => {
    const parse = (): { providers: { provider: string; cli: string; status: string; sessions?: number; detail?: string }[]; counts: Record<string, number>; warnings: string[] } => JSON.parse(harness.stdout);

    it("prints one JSON object with the provider report and the counts, and nothing else on stdout", async () => {
      await harness.enable(["claude-code"]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister, fakeCodexLister([]).lister] });
      expect(parse()).toEqual({
        providers: [{ provider: "claude-code", cli: "found", status: "synced", sessions: 1 }, { provider: "codex", cli: "found", status: "off" }],
        counts: { added: 1, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 },
        warnings: [],
      });
    });

    it("uses the statuses synced, not-installed, off, and failed", async () => {
      await harness.enable(["claude-code", "codex"]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister, fakeCodexLister([], "not-found").lister] });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 0 }, { provider: "codex", cli: "not-found", status: "not-installed" }]);
      await harness.run(["config", "cli", "codex", "off"]);
      await harness.run(["sync", "--json"], { listers: [failing("claude-code", new Error("x"), "not-found"), fakeCodexLister([]).lister] }).catch(() => undefined);
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "not-found", status: "failed", detail: "Error" }, { provider: "codex", cli: "found", status: "off" }]);
    });

    it("keeps stdout parseable when warnings are printed, which go to stderr", async () => {
      await harness.enable(["claude-code"]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister] });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 1 }]);
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister] });
      expect(parse().providers).toEqual([{ provider: "claude-code", cli: "found", status: "synced", sessions: 0 }]);
      expect(harness.stderr).toContain("reported no sessions");
    });

    it("gives a failed provider its fixed detail text, and no other provider a detail", async () => {
      await harness.enable(["claude-code", "codex", "opencode"]);
      const broken = failing("codex", Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" }));
      await harness.run(["sync", "--json"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister, broken] }).catch(() => undefined);
      expect(parse().providers).toEqual([
        { provider: "claude-code", cli: "found", status: "synced", sessions: 1 },
        { provider: "codex", cli: "found", status: "failed", detail: "RangeError, code E_LISTING" },
      ]);
      expect(harness.stdout).not.toContain(SENTINEL);
    });

    it("lists the fixed warning texts, the same ones that go to stderr, and keeps stdout parseable", async () => {
      await harness.enable(["claude-code", "codex", "opencode"]);
      const partial: SessionLister = { ...fakeCodexLister([]).lister, list: async () => ({ sessions: [codexSession("c1")], skipped: 0, complete: false }) };
      await harness.run(["sync", "--json"], { listers: [fakeLister([]).lister, partial] });
      const warning = "codex returned more sessions than Jarbas reads; missing sessions were not checked";
      expect(parse().warnings).toEqual([warning]);
      expect(harness.stderr).toBe(`jarbas: ${warning}\n`);
    });
  });

  describe("detection", () => {
    it("counts a detection that takes longer than the limit as not found, in sync", async () => {
      const hung: SessionLister = { ...fakeCodexLister([]).lister, detect: () => new Promise(() => undefined) };
      await harness.enable(["codex"]);
      const output = await harness.run(["sync"], { listers: [hung], detectTimeoutMs: 20 });
      expect(output).toBe("codex: CLI not found, skipped\n");
    });

    it("uses a 2 second limit when none is injected", async () => {
      await harness.enable(["codex"]);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const detect = vi.fn(() => new Promise<never>(() => undefined));
        const hung: SessionLister = { ...fakeCodexLister([]).lister, detect };
        let output: string | undefined;
        const run = harness.run(["sync"], { listers: [hung] }).then((text) => { output = text; });
        // The config is read from the file first, so the detection starts after real I/O: only then does its timer begin.
        for (let turns = 0; detect.mock.calls.length === 0 && turns < 5000; turns += 1) await new Promise((resolve) => { setImmediate(resolve); });
        expect(detect).toHaveBeenCalled();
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

describe("jarbas list with several providers", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  it("lists only the checked providers and never prints the detection report", async () => {
    await harness.enable(["claude-code"]);
    const claude = fakeLister([discovered(fakeId("s1"))]);
    const codex = fakeCodexLister([discovered(fakeId("c1"), { provider: "codex" })]);
    const output = await harness.run(["list", "--json"], { listers: [claude.lister, codex.lister] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("silently skips a checked Codex whose CLI is not found, and lists the rest", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const codex = fakeCodexLister([discovered(fakeId("c1"), { provider: "codex" })], "not-found");
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([discovered(fakeId("s1"))], "not-found").lister, codex.lister] });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("does not run detection for a provider that does not need its CLI", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const claude = fakeLister([discovered(fakeId("s1"))]);
    const detect = vi.fn(async () => ({ cli: "found" as const }));
    const codex = fakeCodexLister([discovered(fakeId("c1"), { provider: "codex" })]);
    await harness.run(["list", "--json"], { listers: [{ ...claude.lister, detect }, codex.lister] });
    expect(detect).not.toHaveBeenCalled();
    expect(claude.list).toHaveBeenCalledOnce();
    expect(codex.list).toHaveBeenCalledOnce();
  });

  it("does not detect a provider whose CLI is not checked, even when it needs its CLI", async () => {
    await harness.enable(["claude-code"]);
    const detect = vi.fn(async () => ({ cli: "found" as const }));
    const codex = fakeCodexLister([]);
    await harness.run(["list", "--json"], { listers: [fakeLister([]).lister, { ...codex.lister, detect }] });
    expect(detect).not.toHaveBeenCalled();
  });

  it.each([
    ["takes longer than the limit", () => new Promise<never>(() => undefined)],
    ["throws", async () => { throw new Error(SENTINEL); }],
  ])("treats a Codex detection that %s as not found: skipped silently, listing continues", async (_name, detect) => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const codex = fakeCodexLister([discovered(fakeId("c1"), { provider: "codex" })]);
    const output = await harness.run(["list", "--json"], { listers: [fakeLister([discovered(fakeId("s1"))]).lister, { ...codex.lister, detect }], detectTimeoutMs: 20 });
    expect(JSON.parse(output).map((entry: { nativeSessionId: string }) => entry.nativeSessionId)).toEqual([fakeId("s1")]);
    expect(codex.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("is quiet when a checked Codex disappears between detection and start", async () => {
    await harness.enable(["claude-code", "codex", "opencode"]);
    const gone: SessionLister = { provider: "codex", needsCli: true, detect: async () => ({ cli: "found" }), list: async () => { throw new ProviderUnavailableError(); } };
    await harness.run(["list", "--json"], { listers: [gone] });
    expect(harness.stderr).toBe("");
  });

  it("shows the hint only while the setup was never saved", async () => {
    const listers = [fakeLister([]).lister];
    await harness.run(["list", "--json"], { listers });
    expect(harness.stderr).toContain("Run `jarbas` to set it up");
    harness.stderr = "";
    await harness.enable(["codex"]);
    await harness.run(["list", "--json"], { listers });
    expect(harness.stderr).toBe("");
  });
});

describe("jarbas sync and list with OpenCode", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const COUNTS = "Synced: 1 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n";
  const opencodeSession = (id: string) => discovered(fakeId(id, "opencode"), { provider: "opencode", projectPath: harness.project, nativeTitle: "From OpenCode", nativeCreatedAt: "2026-11-17T09:00:00.000Z" });

  it("lists OpenCode only when it is checked with Read sessions, and reports it off otherwise", async () => {
    const opencode = fakeOpencodeLister([opencodeSession("ses_1")]);
    await harness.enable(["claude-code"]);
    const off = await harness.run(["sync"], { listers: [fakeLister([]).lister, opencode.lister] });
    expect(off).toContain("opencode: CLI found, off in the setup, skipped (turn on with: jarbas config cli opencode on)\n");
    expect(opencode.list).not.toHaveBeenCalled();
    await harness.run(["config", "cli", "opencode", "on"]);
    const output = await harness.run(["sync"], { listers: [opencode.lister] });
    expect(output).toBe(`opencode: CLI found, 1 session\n${COUNTS}`);
    expect(opencode.list).toHaveBeenCalledOnce();
  });

  it("skips a missing opencode with nothing on stderr", async () => {
    const opencode = fakeOpencodeLister([], "not-found");
    await harness.enable(["opencode"]);
    expect(await harness.run(["sync"], { listers: [opencode.lister] })).toBe("opencode: CLI not found, skipped\n");
    expect(opencode.list).not.toHaveBeenCalled();
    expect(harness.stderr).toBe("");
  });

  it("stores what it lists, and the entry survives the round trip through list --provider opencode", async () => {
    await harness.enable(["opencode"]);
    await harness.run(["sync"], { listers: [fakeOpencodeLister([opencodeSession("ses_1")]).lister] });
    const listed = JSON.parse(await harness.run(["list", "--no-sync", "--provider", "opencode", "--json"])) as { provider: string; nativeSessionId: string; source: string; native: Record<string, unknown> }[];
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ provider: "opencode", nativeSessionId: fakeId("ses_1", "opencode"), source: "discovered" });
    expect(listed[0]?.native).toEqual({ title: "From OpenCode", createdAt: "2026-11-17T09:00:00.000Z", updatedAt: "2026-11-17T10:00:00.000Z" });
    expect(await harness.run(["list", "--no-sync", "--provider", "codex", "--json"])).toBe("[]\n");
  });

  it("adds a session by hand with --provider opencode, and says which providers are valid when the name is wrong", async () => {
    await harness.run(["add", "--provider", "opencode", "--session-id", "ses_x", "--project", ".", "--title", "By hand"]);
    expect(harness.stdout).toContain("[opencode]");
    await expect(harness.run(["add", "--provider", "gemini", "--session-id", "s", "--project", ".", "--title", "t"])).rejects.toThrow("opencode");
  });

  it("gives one fixed notice for a version 1, on stdout in the report, without a failure or a non-zero exit", async () => {
    await harness.enable(["opencode"]);
    const output = await harness.run(["sync"], { listers: [oldOpencodeLister().lister] });
    expect(output).toBe("opencode: CLI found, skipped (OpenCode 2.0 or newer is needed)\n");
    expect(harness.stderr).toBe("");
  });

  it("reports a version 1 in --json as the status unsupported with the fixed text", async () => {
    await harness.enable(["opencode"]);
    await harness.run(["sync", "--json"], { listers: [oldOpencodeLister().lister] });
    expect(JSON.parse(harness.stdout)).toEqual({
      providers: [{ provider: "opencode", cli: "found", status: "unsupported", detail: "OpenCode 2.0 or newer is needed" }],
      counts: { added: 0, updated: 0, markedMissing: 0, skipped: 0, filteredOut: 0 }, warnings: [],
    });
  });

  it("leaves existing OpenCode entries alone when the program is a version 1", async () => {
    await harness.enable(["opencode"]);
    await harness.run(["sync"], { listers: [fakeOpencodeLister([opencodeSession("ses_1")]).lister] });
    await harness.run(["sync"], { listers: [oldOpencodeLister().lister] });
    expect(JSON.parse(await harness.run(["list", "--no-sync", "--json"]))[0]).toMatchObject({ nativeSessionId: fakeId("ses_1", "opencode"), missing: false });
  });

  it("says the same fixed notice once before list, on stderr, and never as a failure", async () => {
    await harness.enable(["opencode"]);
    await harness.run(["list", "--json"], { listers: [oldOpencodeLister().lister] });
    expect(harness.stderr).toBe("jarbas: OpenCode 2.0 or newer is needed\n");
  });

  it("reports a failing OpenCode listing with the error name and code only", async () => {
    const broken: SessionLister = { ...fakeOpencodeLister([]).lister, list: async () => { throw Object.assign(new Error(SENTINEL), { name: "OpencodeError", code: "E_PROTOCOL" }); } };
    await harness.enable(["opencode"]);
    await expect(harness.run(["sync"], { listers: [broken] })).rejects.toThrow("opencode listing failed (OpencodeError, code E_PROTOCOL)");
    expect(harness.stdout + harness.stderr).not.toContain(SENTINEL);
  });
});
