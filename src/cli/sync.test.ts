import fs from "node:fs/promises";
import path from "node:path";
import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness, discovered, fakeLister, NOW } from "../../test/cli-harness.js";
import type { ListResult } from "../providers/types.js";

const SENTINEL = "SENTINEL fix my secret login flow";

describe("mirante sync", () => {
  const harness = new CliHarness();
  beforeEach(async () => { await harness.setup(); });
  afterEach(async () => {
    expect(vi.mocked(listSessions)).not.toHaveBeenCalled();
    await harness.teardown();
  });

  const entries = async (): Promise<{ nativeSessionId: string; source: string }[]> =>
    (await harness.readJson(harness.catalogFile) as { entries: { nativeSessionId: string; source: string }[] }).entries;
  const consent = async (): Promise<unknown> => (await harness.readJson(harness.configFile) as { discovery: unknown }).discovery;

  it("does nothing and says why when there is no consent and no terminal", async () => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow("not a terminal");
    expect(list).not.toHaveBeenCalled();
    expect(await harness.exists(path.join(harness.home, ".mirante"))).toBe(false);
  });

  it("grants consent with --yes, syncs, prints counts only, and shows the consent text on stderr", async () => {
    const { lister, list } = fakeLister([discovered("s1", { nativeTitle: "Secret-looking title" }), discovered("s2", { projectPath: "/tmp/scratch" })]);
    const output = await harness.run(["sync", "--yes"], { listers: [lister], tempRoots: undefined });
    expect(output).toBe("Synced: 1 added, 0 updated, 0 marked missing, 0 skipped, 1 filtered out.\n");
    expect(list).toHaveBeenCalledOnce();
    expect(await consent()).toEqual({ consent: "granted", consentAt: NOW, syncMode: "auto", include: [], exclude: [] });
    expect((await entries()).map((entry) => entry.nativeSessionId)).toEqual(["s1"]);
    expect(harness.stderr).toContain(harness.catalogFile);
    expect(harness.stderr).toContain(harness.configFile);
  });

  it("states what is read, how, and what is saved before asking", async () => {
    const prompt = vi.fn(async () => "n");
    await harness.run(["sync"], { listers: [fakeLister([]).lister], isInteractive: () => true, prompt });
    for (const phrase of [
      "Claude Code", "listSessions", "beginning and end", "conversation files", "metadata only", "as Claude Code reports it",
      "/rename", "generated from the conversation", "does not save prompts or other conversation content",
    ]) {
      expect(harness.stderr).toContain(phrase);
    }
    expect(harness.stderr).not.toContain("never saves the first prompt");
    expect(prompt).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("[y/N]"));
  });

  it.each(["y", "Y", "yes", " YES "])("grants consent when a person answers %j", async (answer) => {
    const { lister, list } = fakeLister([discovered("s1")]);
    await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: async () => answer });
    expect(list).toHaveBeenCalledOnce();
    expect(await consent()).toMatchObject({ consent: "granted", consentAt: NOW });
  });

  it.each(["n", "no", "", "maybe", "yes please no"])("stores a declined answer %j without reading anything", async (answer) => {
    const { lister, list } = fakeLister([discovered("s1")]);
    const output = await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: async () => answer });
    expect(output).toContain("declined");
    expect(list).not.toHaveBeenCalled();
    expect(await consent()).toMatchObject({ consent: "declined", consentAt: NOW });
    expect(await harness.exists(harness.catalogFile)).toBe(false);
  });

  it("asks again after a decline, and --yes can grant after a decline", async () => {
    const { lister } = fakeLister([discovered("s1")]);
    await harness.run(["sync"], { listers: [lister], isInteractive: () => true, prompt: async () => "n" });
    await expect(harness.run(["sync"], { listers: [lister] })).rejects.toThrow("not a terminal");
    await harness.run(["sync", "--yes"], { listers: [lister] });
    expect(await consent()).toMatchObject({ consent: "granted" });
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
    expect(await harness.run(["sync"], { listers: [lister] })).toBe("Synced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
    expect(await fs.readFile(harness.catalogFile, "utf8")).toBe(before);
  });

  it("fails with a fixed message and the error name and code, and never prints the provider's error message", async () => {
    const lister = { provider: "claude-code" as const, list: async (): Promise<ListResult> => { throw Object.assign(new RangeError(SENTINEL), { code: "E_LISTING" }); } };
    const failure = await harness.run(["sync", "--yes"], { listers: [lister] }).then(() => new Error("did not fail"), (error: unknown) => error as Error);
    expect(failure.message).toBe("claude-code listing failed (RangeError, code E_LISTING)");
    expect(harness.stdout + harness.stderr + failure.message).not.toContain(SENTINEL);
  });

  it("warns on stderr, reports zero changes, and does not fail when a provider lists nothing but the catalog has seen entries", async () => {
    await harness.run(["sync", "--yes"], { listers: [fakeLister([discovered("s1")]).lister] });
    const before = await fs.readFile(harness.catalogFile, "utf8");
    harness.stderr = "";
    const output = await harness.run(["sync"], { listers: [fakeLister([]).lister] });
    expect(output).toBe("Synced: 0 added, 0 updated, 0 marked missing, 0 skipped, 0 filtered out.\n");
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
    const broken = { provider: "claude-code" as const, list: async (): Promise<ListResult> => { throw Object.assign(new Error(`${SENTINEL}\u001b[31m\nsecond line`), { code: "E_LISTING" }); } };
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
    const hung = { provider: "claude-code" as const, list: () => new Promise<ListResult>(() => undefined) };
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
    const broken = { provider: "claude-code" as const, list: async (): Promise<ListResult> => { throw new Error("boom"); } };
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
