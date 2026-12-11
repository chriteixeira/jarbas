import { describe, expect, it } from "vitest";
import { CLAUDE_JUNK, fakeClaude } from "../../../test/fake-claude.js";
import type { ClaudeScript } from "../../../test/fake-claude.js";
import { ACCOUNT_JUNK, FakeChild, accountServer, fakeSpawn } from "../../../test/fake-codex.js";
import type { Provider } from "../../catalog/catalog.js";
import { allows } from "../../config/setup.js";
import type { Setup } from "../../config/setup.js";
import type { AccountProvider } from "../../providers/account.js";
import { CLAUDE_GRACE_MS, CLAUDE_WORST_CASE_MS } from "../../providers/claude/account.js";
import { DETECT_TIMEOUT_MS } from "../../providers/cli-detect.js";
import { GRACE_MS, WORST_CASE_MS } from "../../providers/codex/app-server.js";
import type { SpawnFn } from "../../providers/codex/app-server.js";
import type { SessionLister } from "../../providers/types.js";
import { ACCOUNT_FAILED, ACCOUNT_READ_TIMEOUT_MS, readAccount } from "./account-read.js";
import type { AccountDeps, AccountResult } from "./account-read.js";
import { ACCOUNTS_READ_TIMEOUT_MS, ACCOUNTS_STOP_WAIT_MS, readAccounts, readAccountsWithin } from "./accounts-read.js";
import type { AccountGate } from "./accounts-read.js";

const CLAUDE = "/opt/jarbas-test/bin/claude";
const CODEX = "/opt/jarbas-test/bin/codex";
const HOME = "/opt/jarbas-test/home";
const lister = (provider: Provider, path: string | undefined): SessionLister => ({
  provider, needsCli: provider !== "claude-code", list: async () => ({ sessions: [], skipped: 0 }),
  detect: async () => (path === undefined ? { cli: "not-found" } : { cli: "found", path }),
});
const ALL: readonly Provider[] = ["claude-code", "codex", "opencode"];
const always: AccountGate = () => true;
const live = (): AbortSignal => new AbortController().signal;

/** The fakes of one run: Claude Code's SDK and child, Codex's app-server, and a log of every start in the order it happened. */
function fakes(options: { claude?: ClaudeScript; claudeChild?: FakeChild; codexChild?: FakeChild } = {}) {
  const claudeChild = options.claudeChild ?? new FakeChild();
  const claude = fakeClaude(options.claude ?? {}, claudeChild);
  const codex = fakeSpawn(options.codexChild ?? accountServer());
  const starts: { cli: string; claudeEnded: boolean }[] = [];
  const claudeSpawn: typeof claude.spawnProcess = (...args) => { starts.push({ cli: "claude", claudeEnded: false }); return claude.spawnProcess(...args); };
  const codexSpawn: SpawnFn = (...args) => { starts.push({ cli: "codex", claudeEnded: claudeChild.exitCode !== null }); return codex.spawnProcess(...args); };
  const deps: AccountDeps = {
    listers: [lister("claude-code", CLAUDE), lister("codex", CODEX), lister("opencode", "/opt/jarbas-test/bin/opencode")],
    detectTimeoutMs: 50, home: HOME, claudeQuery: claude.query, claudeSpawn, codexSpawn,
  };
  return { deps, claude, codex, starts, claudeChild };
}

describe("readAccounts", () => {
  it("reads Claude Code, then Codex, one at a time: the second child starts only after the first ended", async () => {
    const run = fakes();
    const result = await readAccounts(["codex", "opencode", "claude-code", "codex"], always, run.deps, live());
    expect(Object.keys(result)).toEqual(["claude-code", "codex"]);
    expect(run.starts).toEqual([{ cli: "claude", claudeEnded: false }, { cli: "codex", claudeEnded: true }]);
    expect(run.claude.record.spawned.map(({ command, cwd }) => ({ command, cwd }))).toEqual([{ command: CLAUDE, cwd: HOME }]);
    expect(run.codex.calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
  });

  it("gives each CLI exactly what the single account read gives it, email and organisation included", async () => {
    const result = await readAccounts(ALL, always, fakes().deps, live());
    for (const provider of ["claude-code", "codex"] as const) {
      const single = await readAccount(new Set([provider]), fakes().deps, live());
      expect(result[provider], provider).toEqual({ state: "read", ...single });
    }
    expect(result["claude-code"]).toMatchObject({ state: "read", outcome: "read", account: { type: "subscription", email: "name@example.com", organization: "Org name", plan: "max" } });
    expect(result.codex).toMatchObject({ state: "read", outcome: "read", account: { type: "subscription", email: "name@example.com", organization: "Workspace name", plan: "plus" } });
    for (const junk of [CLAUDE_JUNK, ACCOUNT_JUNK]) expect(JSON.stringify(result)).not.toContain(junk);
  });

  it("reports each result as soon as it is in, in order, and a throwing listener stops nothing", async () => {
    const run = fakes();
    const seen: [AccountProvider, AccountResult, number][] = [];
    const result = await readAccounts(ALL, always, run.deps, live(), (provider, reported) => {
      seen.push([provider, reported, run.codex.calls.length]);
      throw new Error("listener broke");
    });
    expect(seen.map(([provider]) => provider)).toEqual(["claude-code", "codex"]);
    expect(seen[0]?.[2]).toBe(0); // Claude Code's result was reported before Codex started.
    expect(seen.map(([provider, reported]) => [provider, reported])).toEqual(Object.entries(result));
  });

  it("asks the gate for each CLI: a refused one is `not-checked` and starts nothing", async () => {
    const setup: Setup = { saved: true, clis: ["codex"], features: [] };
    const run = fakes();
    const result = await readAccounts(ALL, (provider) => allows(setup, "account", provider), run.deps, live());
    expect(result["claude-code"]).toEqual({ state: "not-checked" });
    expect(result.codex).toMatchObject({ state: "read", outcome: "read" });
    expect(run.starts.map(({ cli }) => cli)).toEqual(["codex"]);
  });

  it("gives nothing for a CLI with no reader, and `failed`, starting nothing, when detection finds no program", async () => {
    expect(await readAccounts(["opencode"], always, fakes().deps, live())).toEqual({});
    const run = fakes();
    const deps = { ...run.deps, listers: [lister("claude-code", undefined), lister("codex", "bin/codex")] };
    expect(await readAccounts(ALL, always, deps, live())).toEqual({ "claude-code": { state: "read", ...ACCOUNT_FAILED }, codex: { state: "read", ...ACCOUNT_FAILED } });
    expect(run.starts).toEqual([]);
  });

  it("reads the next CLI after a failed one", async () => {
    const run = fakes({ claude: { usage: { error: new Error(`${CLAUDE_JUNK} not logged in`) } } });
    const result = await readAccounts(ALL, always, run.deps, live());
    expect(result["claude-code"]).toEqual({ state: "read", outcome: "failed" });
    expect(result.codex).toMatchObject({ state: "read", outcome: "read" });
    expect(run.starts).toEqual([{ cli: "claude", claudeEnded: false }, { cli: "codex", claudeEnded: true }]); // The failed child was stopped first.
  });

  it("stops the running child on an abort, starts no further one, and drops the aborted result", async () => {
    const claudeChild = new FakeChild();
    claudeChild.exitOnStdinEnd = false;
    const run = fakes({ claude: { usage: "none" }, claudeChild });
    const controller = new AbortController();
    const seen: AccountProvider[] = [];
    const pending = readAccounts(ALL, always, run.deps, controller.signal, (provider) => { seen.push(provider); });
    await expect.poll(() => run.claude.record.usageCalls.length).toBe(1);
    controller.abort();
    expect(await pending).toEqual({});
    expect(claudeChild.signals[0]).toBe("SIGTERM");
    expect(run.claude.record.closes).toBe(1);
    expect(run.codex.calls).toEqual([]);
    expect(seen).toEqual([]);
  });

  it("starts nothing when the signal was aborted before the read or while detection ran", async () => {
    const before = fakes();
    expect(await readAccounts(ALL, always, before.deps, AbortSignal.abort())).toEqual({});
    const during = fakes();
    const controller = new AbortController();
    const aborting: SessionLister = { ...lister("claude-code", CLAUDE), detect: async () => { controller.abort(); return { cli: "found", path: CLAUDE }; } };
    expect(await readAccounts(ALL, always, { ...during.deps, listers: [aborting, ...during.deps.listers] }, controller.signal)).toEqual({});
    expect([...before.starts, ...during.starts]).toEqual([]);
  });

  it("is bounded by the sum, for each CLI in turn, of detection and its reader's worst case, and one more wait", () => {
    expect(ACCOUNTS_READ_TIMEOUT_MS).toBe(DETECT_TIMEOUT_MS + CLAUDE_WORST_CASE_MS + DETECT_TIMEOUT_MS + WORST_CASE_MS + GRACE_MS);
    expect(ACCOUNTS_READ_TIMEOUT_MS).toBe(14_100);
    expect(ACCOUNTS_READ_TIMEOUT_MS).toBeGreaterThan(ACCOUNT_READ_TIMEOUT_MS);
  });
});

describe("readAccountsWithin", () => {
  /** Runs it and gathers what it reported, in order. */
  async function run(deps: AccountDeps, gate: AccountGate, signal: AbortSignal, timeoutMs: number): Promise<[AccountProvider, AccountResult][]> {
    const seen: [AccountProvider, AccountResult][] = [];
    await readAccountsWithin(ALL, gate, deps, signal, (provider, result) => { seen.push([provider, result]); }, timeoutMs);
    return seen;
  }

  it("reports what `readAccounts` reports when the read ends in time", async () => {
    const seen = await run(fakes().deps, always, live(), ACCOUNTS_READ_TIMEOUT_MS);
    expect(seen.map(([provider]) => provider)).toEqual(["claude-code", "codex"]);
    expect(seen.map(([, result]) => result)).toEqual(Object.values(await readAccounts(ALL, always, fakes().deps, live())));
  });

  it("past its bound stops the child and reports every CLI not reported yet: `failed` when the gate allows it, `not-checked` when not", async () => {
    const claudeChild = new FakeChild();
    claudeChild.exitOnStdinEnd = false;
    const slow = fakes({ claude: { usage: "none" }, claudeChild });
    const seen = await run(slow.deps, (provider) => provider === "claude-code", live(), 100);
    expect(seen).toEqual([["claude-code", { state: "read", ...ACCOUNT_FAILED }], ["codex", { state: "not-checked" }]]);
    expect(claudeChild.signals[0]).toBe("SIGTERM"); // Resolved only once the child was stopped.
    expect(slow.codex.calls).toEqual([]);
  });

  it("reports nothing more after an abort, also when the abort comes before its bound, and nothing at all for a signal aborted before", async () => {
    const claudeChild = new FakeChild();
    claudeChild.exitOnStdinEnd = false;
    const slow = fakes({ claude: { usage: "none" }, claudeChild });
    const controller = new AbortController();
    const pending = run(slow.deps, always, controller.signal, ACCOUNTS_READ_TIMEOUT_MS);
    await expect.poll(() => slow.claude.record.usageCalls.length).toBe(1);
    controller.abort();
    expect(await pending).toEqual([]);
    expect(claudeChild.signals[0]).toBe("SIGTERM");
    const before = fakes();
    expect(await run(before.deps, always, AbortSignal.abort(), ACCOUNTS_READ_TIMEOUT_MS)).toEqual([]);
    expect(before.starts).toEqual([]);
  });

  it("waits, on a stop, long enough for a reader that was closing after an answer: three waits and one more", () => {
    expect(ACCOUNTS_STOP_WAIT_MS).toBe(3 * Math.max(CLAUDE_GRACE_MS, GRACE_MS) + GRACE_MS);
    expect(ACCOUNTS_STOP_WAIT_MS).toBe(1200);
  });
});
