import { afterEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_INFO, CLAUDE_JUNK, CLAUDE_USAGE, RESET_5H, RESET_WEEK, fakeClaude } from "../../../test/fake-claude.js";
import type { ClaudeScript } from "../../../test/fake-claude.js";
import { FakeChild } from "../../../test/fake-codex.js";
import { ACCOUNT_TEXT_MAX, PLAN_TEXT_MAX } from "../account.js";
import type { Account } from "../account.js";
import { CLAUDE_ACCOUNT_DEADLINE_MS, CLAUDE_GRACE_MS, CLAUDE_WORST_CASE_MS, ClaudeAccountError, readClaudeAccount } from "./account.js";

const CLAUDE = "/opt/jarbas-test/bin/claude";
const HOME = "/opt/jarbas-test/home";
const seconds = (iso: string): number => Date.parse(iso) / 1000;
const noHook = { once: () => undefined, off: () => undefined };

async function read(script: ClaudeScript = {}, extra: { signal?: AbortSignal; deadlineMs?: number; command?: string; home?: string; child?: FakeChild } = {}) {
  const fake = fakeClaude(script, extra.child);
  const outcome = await readClaudeAccount({
    command: extra.command ?? CLAUDE, home: extra.home ?? HOME, signal: extra.signal ?? new AbortController().signal,
    query: fake.query, spawnProcess: fake.spawnProcess, deadlineMs: extra.deadlineMs ?? 500, graceMs: 20, processHook: noHook,
  }).then((account) => ({ account, error: undefined }), (error: unknown) => ({ account: undefined, error: error as Error }));
  return { ...outcome, ...fake };
}

/** The read with this `accountInfo()` (merged into the subscription one) and this usage reply. */
const withInfo = (info: Record<string, unknown>, usage: unknown = CLAUDE_USAGE) => read({ accountInfo: { value: { ...CLAUDE_INFO, ...info } }, usage: { value: usage } });
const withUsage = (usage: Record<string, unknown>) => read({ usage: { value: { ...CLAUDE_USAGE, ...usage } } });
const NO_LIMITS = { session: CLAUDE_USAGE.session, subscription_type: null, rate_limits_available: false, rate_limits: null, behaviors: null };

afterEach(() => { vi.unstubAllEnvs(); });

describe("readClaudeAccount", () => {
  it("reads a subscription with every window into a fresh object of the whitelisted fields only, in the page's units", async () => {
    const { account, error, record, child } = await read();
    expect(error).toBeUndefined();
    expect(account).toEqual({
      type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max",
      limits: [
        { usedPercent: 42, windowDurationMins: 300, resetsAt: seconds(RESET_5H) },
        { usedPercent: 17, windowDurationMins: 10080, resetsAt: seconds(RESET_WEEK) },
        { usedPercent: 81, windowDurationMins: 10080, resetsAt: seconds(RESET_WEEK), model: "opus" },
        { usedPercent: 96, windowDurationMins: 10080, model: "sonnet" },
      ],
    } satisfies Account);
    expect(JSON.stringify(account)).not.toContain(CLAUDE_JUNK); // tokenSource, oauth apps, model_scoped, extra_usage, session, behaviors.
    expect(record.accountInfoCalls).toBe(1);
    expect(record.closes).toBe(1);
    expect(child.exitCode).not.toBeNull();
    expect(child.signals).toEqual([]); // It ended on its own when its stdin closed.
  });

  it("starts only the detected program, in the home directory, through Jarbas's spawn, with the SDK's arguments and environment", async () => {
    const { record } = await read();
    expect(record.spawned).toEqual([{ command: CLAUDE, args: ["--output-format", "stream-json", "--input-format", "stream-json"], cwd: HOME, env: { FAKE_ENV: "1" } }]);
  });

  it("passes the isolation options to `query()`: the detected program, no settings, hooks, plugins, MCP servers, tools, or transcript", async () => {
    const { record } = await read();
    expect(record.options).toHaveLength(1);
    const options = record.options[0] ?? {};
    expect(options).toMatchObject({
      pathToClaudeCodeExecutable: CLAUDE, cwd: HOME, settingSources: [], strictMcpConfig: true, persistSession: false, tools: [], permissionMode: "dontAsk",
    });
    expect(options.spawnClaudeCodeProcess).toBeTypeOf("function");
    expect(options.abortController).toBeInstanceOf(AbortController);
    for (const key of ["mcpServers", "hooks", "plugins", "agents", "allowedTools", "canUseTool", "env", "stderr", "settings", "resume", "continue", "debug", "debugFile", "enableFileCheckpointing", "allowDangerouslySkipPermissions", "extraArgs"]) {
      expect(options, key).not.toHaveProperty(key);
    }
    expect(Object.keys(options).sort()).toEqual(["abortController", "cwd", "pathToClaudeCodeExecutable", "permissionMode", "persistSession", "settingSources", "spawnClaudeCodeProcess", "strictMcpConfig", "tools"]);
  });

  it("calls the usage method with `skipBehaviors: true`, so Claude Code never scans the local transcripts for it", async () => {
    const { record } = await read();
    expect(record.usageCalls).toEqual([{ skipBehaviors: true }]);
  });

  it("never yields a message on the input (no prompt), and keeps the input open until the answers are in, then ends it", async () => {
    const { record } = await read();
    expect(record.yielded).toEqual([]);
    expect(record.inputOpenAtUsage).toEqual([true]);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(record.inputEnded).toBe(true);
  });

  it("shows the kind of a login with no plan limits, and asks no usage for a cloud provider", async () => {
    const cases: [string, Record<string, unknown>, Account, boolean][] = [
      ["Amazon Bedrock", { apiProvider: "bedrock", email: undefined }, { type: "kind", kind: "amazonBedrock" }, false],
      ["Google Vertex AI", { apiProvider: "vertex", email: undefined }, { type: "kind", kind: "googleVertex" }, false],
      ["Foundry with an email", { apiProvider: "foundry" }, { type: "other", email: "name@example.com" }, false],
      ["a gateway with no email", { apiProvider: "gateway", email: undefined }, { type: "other" }, false],
      ["a provider this version does not know", { apiProvider: CLAUDE_JUNK, email: undefined }, { type: "other" }, false],
      ["an API key", { apiKeySource: "ANTHROPIC_API_KEY", subscriptionType: undefined, email: undefined, organization: undefined }, { type: "kind", kind: "apiKey" }, true],
      ["a Console login (managed key)", { apiKeySource: "/login managed key", subscriptionType: undefined }, { type: "kind", kind: "apiKey" }, true],
      ["an API key next to a plan left from an older login", { apiKeySource: "ANTHROPIC_API_KEY", subscriptionType: "max" }, { type: "kind", kind: "apiKey" }, true],
    ];
    for (const [name, info, expected, asksUsage] of cases) {
      const { account, error, record } = await withInfo(info, NO_LIMITS);
      expect(error, name).toBeUndefined();
      expect(account, name).toEqual(expected);
      expect(record.usageCalls.length, name).toBe(asksUsage ? 1 : 0);
      expect(JSON.stringify(account), name).not.toContain(CLAUDE_JUNK);
    }
  });

  it("shows a subscription with no limit rows, quietly, when the plan limits are not available", async () => {
    const { account } = await withInfo({}, { ...NO_LIMITS, subscription_type: "pro" });
    expect(account).toEqual({ type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "pro" });
    const fromInfo = await withInfo({ subscriptionType: "team" }, NO_LIMITS);
    expect(fromInfo.account).toEqual({ type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "team" });
    const windowless = await withUsage({ rate_limits: { five_hour: null, seven_day: { utilization: null, resets_at: RESET_WEEK } } });
    expect(windowless.account).not.toHaveProperty("limits");
  });

  it("shows the email of a login with no plan and no API key", async () => {
    const { account } = await withInfo({ subscriptionType: undefined, apiKeySource: "none" }, NO_LIMITS);
    expect(account).toEqual({ type: "other", email: "name@example.com" });
  });

  it("fails with the fixed error when there is no login", async () => {
    for (const info of [{}, { apiProvider: "firstParty", apiKeySource: "none" }, { apiKeySource: "oauth" }, { apiKeySource: CLAUDE_JUNK }, { email: "bad\u001b[2J" }]) {
      const { error } = await read({ accountInfo: { value: info }, usage: { value: NO_LIMITS } });
      expect(error, JSON.stringify(info)).toEqual(new ClaudeAccountError());
    }
  });

  it("fails with the fixed error, never the provider's text, when the usage method is missing or throws", async () => {
    const missing = await read({ usage: "missing" });
    expect(missing.error).toEqual(new ClaudeAccountError());
    const throwing = await read({ usage: { error: new Error(`${CLAUDE_JUNK} unknown control request get_usage for name@example.com`) } });
    expect(throwing.error).toEqual(new ClaudeAccountError());
    expect(throwing.error?.message).not.toMatch(/SENTINEL|example\.com|get_usage/);
    const infoThrowing = await read({ accountInfo: { error: new Error(`${CLAUDE_JUNK} not logged in`) } });
    expect(infoThrowing.error).toEqual(new ClaudeAccountError());
    for (const result of [missing, throwing, infoThrowing]) expect(result.record.closes).toBe(1);
  });

  it("fails on an unusable reply, and checks each window on its own", async () => {
    for (const info of [null, "name@example.com", 42]) expect((await read({ accountInfo: { value: info } })).error, JSON.stringify(info)).toEqual(new ClaudeAccountError());
    for (const usage of [null, "x", {}, { rate_limits_available: "yes" }]) expect((await read({ usage: { value: usage } })).error, JSON.stringify(usage)).toEqual(new ClaudeAccountError());
    const { account } = await withUsage({
      rate_limits: {
        five_hour: { utilization: 120.4, resets_at: "not a date" },
        seven_day: { utilization: "a lot", resets_at: RESET_WEEK },
        seven_day_opus: { utilization: -3, resets_at: 12 },
        seven_day_sonnet: { utilization: 49.5, resets_at: "1969-12-31T00:00:00Z" },
      },
    });
    expect(account).toMatchObject({ limits: [{ usedPercent: 100, windowDurationMins: 300 }, { usedPercent: 0, model: "opus" }, { usedPercent: 50, model: "sonnet" }] });
    expect(account).not.toHaveProperty("limits.0.resetsAt");
    expect(account).not.toHaveProperty("limits.1.resetsAt");
    expect(account).not.toHaveProperty("limits.2.resetsAt");
    expect(account).not.toHaveProperty("limits.3");
    expect((await withUsage({ rate_limits: "full" })).account).toMatchObject({ plan: "max" }); // A broken `rate_limits` is no window, not a failure.
  });

  it("leaves out an email, organisation, or plan that is not text, is empty, has a control character, or is too long; never repairs one", async () => {
    for (const bad of ["", "   ", "x".repeat(ACCOUNT_TEXT_MAX + 1), "name@example.com\u001b[2J", 3, null]) {
      const { account, error } = await withInfo({ email: bad, organization: bad });
      expect(error, JSON.stringify(bad)).toBeUndefined();
      expect(account, JSON.stringify(bad)).not.toHaveProperty("email");
      expect(account, JSON.stringify(bad)).not.toHaveProperty("organization");
    }
    expect((await withUsage({ subscription_type: "self_serve_business_usage_based" })).account).toHaveProperty("plan", `${"self_serve_business_usage_based".slice(0, PLAN_TEXT_MAX - 1)}…`);
    for (const plan of ["unknown", "max\u001b[2J"]) {
      const { account } = await withInfo({ subscriptionType: plan }, { ...CLAUDE_USAGE, subscription_type: plan });
      expect(account, plan).not.toHaveProperty("plan");
    }
  });

  it("fails at the deadline, closes the query, and stops a child that does not end on its own", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    child.ignored.add("SIGTERM");
    const { error, record } = await read({ usage: "none" }, { deadlineMs: 50, child });
    expect(error).toEqual(new ClaudeAccountError());
    expect(record.closes).toBe(1);
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("asks nothing more when the first answer comes after the deadline", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const late = new Promise((resolve) => { answer = resolve; });
    const fake = fakeClaude({});
    const query = fake.query;
    const slow: typeof query = (params) => ({ ...query(params), accountInfo: () => late as ReturnType<ReturnType<typeof query>["accountInfo"]> }) as ReturnType<typeof query>;
    const outcome = readClaudeAccount({ command: CLAUDE, home: HOME, signal: new AbortController().signal, query: slow, spawnProcess: fake.spawnProcess, deadlineMs: 30, graceMs: 10, processHook: noHook });
    await expect(outcome).rejects.toEqual(new ClaudeAccountError());
    answer(CLAUDE_INFO);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(fake.record.usageCalls).toEqual([]);
  });

  it("stops at once when the page is left: the query is closed and the child gets SIGTERM", async () => {
    const child = new FakeChild();
    child.exitOnStdinEnd = false;
    const controller = new AbortController();
    const fake = fakeClaude({ usage: "none" }, child);
    const pending = readClaudeAccount({ command: CLAUDE, home: HOME, signal: controller.signal, query: fake.query, spawnProcess: fake.spawnProcess, deadlineMs: 5000, graceMs: 20, processHook: noHook });
    await expect.poll(() => fake.record.usageCalls.length).toBe(1);
    controller.abort();
    await expect(pending).rejects.toEqual(new ClaudeAccountError());
    expect(fake.record.closes).toBe(1);
    expect(child.signals[0]).toBe("SIGTERM");
    expect(child.exitCode).not.toBeNull();
  });

  it("starts nothing when the page was already left, or the program or home is not an absolute path", async () => {
    const controller = new AbortController();
    controller.abort();
    for (const extra of [{ signal: controller.signal }, { command: "claude" }, { home: "home" }]) {
      const { error, record } = await read({}, extra);
      expect(error, JSON.stringify(Object.keys(extra))).toEqual(new ClaudeAccountError());
      expect(record.options).toEqual([]);
      expect(record.spawned).toEqual([]);
    }
  });

  it("calls nothing and fails while DEBUG_CLAUDE_AGENT_SDK is set (the SDK would write to stderr and log the program path), and leaves the variable as it is", async () => {
    for (const value of ["1", "0", ""]) {
      vi.stubEnv("DEBUG_CLAUDE_AGENT_SDK", value);
      const { error, record } = await read();
      expect(error, value).toEqual(new ClaudeAccountError());
      expect(record.options, value).toEqual([]);
      expect(record.spawned, value).toEqual([]);
      expect(process.env.DEBUG_CLAUDE_AGENT_SDK, value).toBe(value);
    }
  });

  it("refuses a start of any other program than the detected one (the SDK swaps a `.js` path for a runtime) and fails", async () => {
    const { error, record } = await read({ command: () => "/usr/local/bin/node" });
    expect(error).toEqual(new ClaudeAccountError());
    expect(record.spawned).toEqual([]);
    expect(record.closes).toBe(1);
  });

  it("keeps its worst case, the stop included, at the deadline and three waits", () => {
    expect(CLAUDE_WORST_CASE_MS).toBe(CLAUDE_ACCOUNT_DEADLINE_MS + 3 * CLAUDE_GRACE_MS);
    expect(CLAUDE_ACCOUNT_DEADLINE_MS).toBe(5000);
  });
});
