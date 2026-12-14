import { describe, expect, it, vi } from "vitest";
import { CLAUDE_JUNK, fakeClaude } from "../../../test/fake-claude.js";
import { ACCOUNT_JUNK, accountServer, fakeSpawn } from "../../../test/fake-codex.js";
import type { Provider } from "../../catalog/catalog.js";
import { CLAUDE_WORST_CASE_MS } from "../../providers/claude/account.js";
import { DETECT_TIMEOUT_MS } from "../../providers/cli-detect.js";
import { WORST_CASE_MS } from "../../providers/codex/app-server.js";
import type { SpawnFn } from "../../providers/codex/app-server.js";
import type { CliDetection, SessionLister } from "../../providers/types.js";
import { ACCOUNT_FAILED, ACCOUNT_READ_TIMEOUT_MS, readAccount } from "./account-read.js";
import type { AccountDeps } from "./account-read.js";

const CODEX = "/opt/jarbas-test/bin/codex";
const codexLister = (detect: () => Promise<CliDetection>): SessionLister => ({ provider: "codex", needsCli: true, detect, list: async () => ({ sessions: [], skipped: 0 }) });
const found = codexLister(async () => ({ cli: "found", path: CODEX }));
const CLAUDE = "/opt/jarbas-test/bin/claude";
const claudeLister: SessionLister = { provider: "claude-code", needsCli: false, detect: async () => ({ cli: "found", path: CLAUDE }), list: async () => ({ sessions: [], skipped: 0 }) };
const HOME = "/opt/jarbas-test/home";
const CODEX_ONLY: ReadonlySet<Provider> = new Set(["codex"]);
/** The Codex read, as the overview starts it. */
const readCodex = (deps: { lister: SessionLister | undefined; detectTimeoutMs: number; spawnProcess: SpawnFn }, signal: AbortSignal) =>
  readAccount(CODEX_ONLY, { listers: deps.lister === undefined ? [] : [deps.lister], detectTimeoutMs: deps.detectTimeoutMs, home: HOME, codexSpawn: deps.spawnProcess }, signal);
const neverSpawn = (): { spawnProcess: SpawnFn; calls: unknown[] } => {
  const calls: unknown[] = [];
  return { calls, spawnProcess: (command, args) => { calls.push({ command, args }); throw new Error("must not start"); } };
};

describe("readAccount", () => {
  it("returns the whitelisted account of the program detection found", async () => {
    const child = accountServer();
    const spawn = fakeSpawn(child);
    const result = await readCodex({ lister: found, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, new AbortController().signal);
    expect(result).toMatchObject({ outcome: "read", account: { type: "subscription", service: "chatgpt", email: "name@example.com" } });
    expect(JSON.stringify(result)).not.toContain(ACCOUNT_JUNK);
    expect(spawn.calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
  });

  it.each<[string, SessionLister | undefined]>([
    ["no Codex lister", undefined],
    ["Codex not found", codexLister(async () => ({ cli: "not-found" }))],
    ["a relative path", codexLister(async () => ({ cli: "found", path: "bin/codex" }))],
    ["a detection that throws", codexLister(async () => { throw new Error(`${CODEX} broke`); })],
  ])("fails, starting nothing, with %s", async (_name, lister) => {
    const spawn = neverSpawn();
    expect(await readCodex({ lister, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, new AbortController().signal)).toEqual(ACCOUNT_FAILED);
    expect(spawn.calls).toEqual([]);
  });

  it("starts nothing when the page was left while detection ran", async () => {
    const controller = new AbortController();
    const spawn = neverSpawn();
    const lister = codexLister(async () => { controller.abort(); return { cli: "found", path: CODEX }; });
    expect(await readCodex({ lister, detectTimeoutMs: 50, spawnProcess: spawn.spawnProcess }, controller.signal)).toEqual(ACCOUNT_FAILED);
    expect(spawn.calls).toEqual([]);
  });

  it("turns every failure into the same `failed`, with no reason and no text", async () => {
    const child = accountServer({ error: { code: -32000, message: `${ACCOUNT_JUNK} not logged in` } });
    const result = await readCodex({ lister: found, detectTimeoutMs: 50, spawnProcess: fakeSpawn(child).spawnProcess }, new AbortController().signal);
    expect(result).toEqual({ outcome: "failed" });
    const throwing = vi.fn<SpawnFn>(() => { throw Object.assign(new Error(`spawn ${CODEX} ENOENT`), { code: "ENOENT" }); });
    expect(await readCodex({ lister: found, detectTimeoutMs: 50, spawnProcess: throwing }, new AbortController().signal)).toEqual({ outcome: "failed" });
  });

  it("stops the child when the signal is aborted during the conversation", async () => {
    const child = accountServer(undefined, "none");
    const controller = new AbortController();
    const pending = readCodex({ lister: found, detectTimeoutMs: 50, spawnProcess: fakeSpawn(child).spawnProcess }, controller.signal);
    await vi.waitFor(() => { expect(child.received.map((message) => message.method)).toContain("account/rateLimits/read"); });
    controller.abort();
    expect(await pending).toEqual(ACCOUNT_FAILED);
    expect(child.signals[0]).toBe("SIGTERM");
  });

  it("allows detection and each reader's whole worst case before its own bound ends the read", () => {
    expect(ACCOUNT_READ_TIMEOUT_MS).toBeGreaterThan(DETECT_TIMEOUT_MS + WORST_CASE_MS);
    expect(ACCOUNT_READ_TIMEOUT_MS).toBeGreaterThan(DETECT_TIMEOUT_MS + CLAUDE_WORST_CASE_MS);
    expect(ACCOUNT_READ_TIMEOUT_MS).toBe(8_200);
  });

  it("runs Claude Code's reader for Claude Code, with the program detection found and the home as its working directory", async () => {
    const fake = fakeClaude();
    const result = await readAccount(new Set(["claude-code"]), { listers: [claudeLister], detectTimeoutMs: 50, home: HOME, claudeQuery: fake.query, claudeSpawn: fake.spawnProcess }, new AbortController().signal);
    expect(result).toMatchObject({ outcome: "read", account: { type: "subscription", service: "claude", email: "name@example.com" } });
    expect(JSON.stringify(result)).not.toContain(CLAUDE_JUNK);
    expect(fake.record.spawned.map(({ command, cwd }) => ({ command, cwd }))).toEqual([{ command: CLAUDE, cwd: HOME }]);
  });

  it("fails, starting nothing, for anything but exactly one CLI with a reader", async () => {
    const fake = fakeClaude();
    const codex = neverSpawn();
    const deps: AccountDeps = { listers: [claudeLister, found], detectTimeoutMs: 50, home: HOME, claudeQuery: fake.query, claudeSpawn: fake.spawnProcess, codexSpawn: codex.spawnProcess };
    for (const allowed of [new Set<Provider>(), new Set<Provider>(["opencode"]), new Set<Provider>(["claude-code", "codex"])]) {
      expect(await readAccount(allowed, deps, new AbortController().signal), JSON.stringify([...allowed])).toEqual(ACCOUNT_FAILED);
    }
    expect(fake.record.options).toEqual([]);
    expect(codex.calls).toEqual([]);
  });

  it("turns a Claude Code failure into the same `failed`", async () => {
    const fake = fakeClaude({ usage: { error: new Error(`${CLAUDE_JUNK} not logged in`) } });
    const result = await readAccount(new Set(["claude-code"]), { listers: [claudeLister], detectTimeoutMs: 50, home: HOME, claudeQuery: fake.query, claudeSpawn: fake.spawnProcess }, new AbortController().signal);
    expect(result).toEqual({ outcome: "failed" });
  });
});
