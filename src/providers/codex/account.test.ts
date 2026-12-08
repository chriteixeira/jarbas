import { describe, expect, it } from "vitest";
import { ACCOUNT_JUNK, CHATGPT_ACCOUNT, RATE_LIMITS, FakeChild, accountServer, fakeSpawn } from "../../../test/fake-codex.js";
import type { Message, Reply } from "../../../test/fake-codex.js";
import { ACCOUNT_TEXT_MAX, PLAN_TEXT_MAX, visibleText } from "../account.js";
import type { Account } from "../account.js";
import { readCodexAccount } from "./account.js";
import { AppServerError } from "./app-server.js";

const CODEX = "/opt/jarbas-test/bin/codex";
const FAST = { command: CODEX, deadlineMs: 500, graceMs: 20 };
const PROVIDER_TEXT = "SENTINEL provider says: token expired for name@example.com";

async function read(child: FakeChild, extra: { signal?: AbortSignal; deadlineMs?: number } = {}) {
  const spawn = fakeSpawn(child);
  const outcome = await readCodexAccount({ ...FAST, ...extra, spawnProcess: spawn.spawnProcess }).then(
    (account) => ({ account, error: undefined }),
    (error: unknown) => ({ account: undefined, error: error as Error }),
  );
  return { ...outcome, calls: spawn.calls, methods: child.received.map((message) => message.method) };
}

/** The account read with this `account/read` account (merged into the ChatGPT one) and this rate-limits result. */
const chatgpt = (account: Message, rateLimits: Reply = { result: RATE_LIMITS }) => read(accountServer({ result: { ...CHATGPT_ACCOUNT, account: { ...CHATGPT_ACCOUNT.account, ...account } } }, rateLimits));
const withWindows = (rateLimits: Message) => read(accountServer(undefined, { result: { rateLimits } }));

describe("readCodexAccount", () => {
  it("reads a ChatGPT login with both windows into a fresh object of the whitelisted fields only", async () => {
    const { account, error, calls, methods } = await read(accountServer());
    expect(error).toBeUndefined();
    expect(account).toEqual({
      type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name", plan: "plus",
      limits: [{ usedPercent: 42, windowDurationMins: 300, resetsAt: 1_796_747_400 }, { usedPercent: 17, windowDurationMins: 10080, resetsAt: 1_797_066_000 }],
    } satisfies Account);
    expect(JSON.stringify(account)).not.toContain(ACCOUNT_JUNK);
    expect(calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
    expect(methods).toEqual(["initialize", "initialized", "account/read", "account/rateLimits/read"]);
  });

  it("sends `account/read` with `{}` (never `refreshToken`) and `account/rateLimits/read` with no params, and calls nothing else", async () => {
    const child = accountServer();
    await read(child);
    const [accountRead, rateLimitsRead] = child.received.slice(2);
    expect(accountRead).toEqual({ id: 2, method: "account/read", params: {} });
    expect(rateLimitsRead).toEqual({ id: 3, method: "account/rateLimits/read" });
    expect(JSON.stringify(child.received)).not.toMatch(/refreshToken|getAuthStatus|config\/read/);
  });

  it("asks for no rate limits for a login that has none: API key, Amazon Bedrock, Google Cloud, and a type it does not know", async () => {
    for (const [type, expected] of [["apiKey", { type: "kind", kind: "apiKey" }], ["amazonBedrock", { type: "kind", kind: "amazonBedrock" }], ["gcp", { type: "kind", kind: "googleCloud" }], ["somethingNew", { type: "other" }], ["toString", { type: "other" }]] as const) {
      const { account, methods } = await read(accountServer({ result: { account: { type, email: ACCOUNT_JUNK }, requiresOpenaiAuth: false } }));
      expect(account, type).toEqual(expected);
      expect(methods, type).not.toContain("account/rateLimits/read");
    }
  });

  it("fails with a fixed error when there is no login (`account: null`), with no rate-limits call", async () => {
    const { error, methods } = await read(accountServer({ result: { account: null, requiresOpenaiAuth: true } }));
    expect(error).toEqual(new AppServerError("E_PROTOCOL"));
    expect(methods).not.toContain("account/rateLimits/read");
  });

  it.each<[string, unknown]>([
    ["a result that is not an object", "chatgpt"],
    ["no account field", { requiresOpenaiAuth: true }],
    ["an account with no type", { account: { email: "name@example.com" } }],
    ["an account type that is not a string", { account: { type: 7 } }],
    ["an account that is a list", { account: [] }],
  ])("fails on a malformed `account/read` result: %s", async (_name, result) => {
    expect((await read(accountServer({ result }))).error).toEqual(new AppServerError("E_PROTOCOL"));
  });

  it("fails with a fixed error, never the provider's text, when either call returns an error", async () => {
    for (const reply of [[{ error: { code: -32000, message: PROVIDER_TEXT } }, undefined], [undefined, { error: { code: -32000, message: PROVIDER_TEXT, data: { reason: PROVIDER_TEXT } } }]] as const) {
      const { error } = await read(accountServer(reply[0], reply[1]));
      expect(error).toEqual(new AppServerError("E_SERVER_ERROR"));
      expect(`${String(error?.message)} ${String(error?.stack)} ${JSON.stringify(error)}`).not.toContain("SENTINEL");
    }
  });

  it("treats upstream's `usageUnavailable` error of the rate limits as no limits, not as a failure", async () => {
    const { account, error } = await read(accountServer(undefined, { error: { code: -32600, message: PROVIDER_TEXT, data: { reason: "usageUnavailable" } } }));
    expect(error).toBeUndefined();
    expect(account).toEqual({ type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name", plan: "plus" });
    // The same code with another reason is a failure.
    expect((await read(accountServer(undefined, { error: { code: -32600, message: "x", data: { reason: "other" } } }))).error).toEqual(new AppServerError("E_SERVER_ERROR"));
  });

  it("fails on a rate-limits result without `rateLimits`", async () => {
    expect((await read(accountServer(undefined, { result: { rateLimitsByLimitId: {} } }))).error).toEqual(new AppServerError("E_PROTOCOL"));
    expect((await read(accountServer(undefined, { result: null }))).error).toEqual(new AppServerError("E_PROTOCOL"));
  });

  it("reports no limits, quietly, when both windows are null, absent, or unusable", async () => {
    for (const rateLimits of [{ primary: null, secondary: null }, {}, { primary: { usedPercent: "42" }, secondary: { windowDurationMins: 300 } }]) {
      const { account, error } = await withWindows(rateLimits);
      expect(error, JSON.stringify(rateLimits)).toBeUndefined();
      expect(account, JSON.stringify(rateLimits)).not.toHaveProperty("limits");
    }
  });

  it("keeps a usable window when the other is not, and checks each field on its own", async () => {
    const { account } = await withWindows({ primary: { usedPercent: 120.4, windowDurationMins: -5, resetsAt: null }, secondary: { usedPercent: "a lot" } });
    expect(account).toMatchObject({ limits: [{ usedPercent: 100 }] });
    expect(account).not.toHaveProperty("limits.1");
    expect(account).not.toHaveProperty("limits.0.windowDurationMins");
    expect(account).not.toHaveProperty("limits.0.resetsAt");
    const rounded = await withWindows({ primary: { usedPercent: -3, windowDurationMins: 90.5, resetsAt: 0 }, secondary: { usedPercent: 49.5, windowDurationMins: 60, resetsAt: 1.5 } });
    expect(rounded.account).toMatchObject({ limits: [{ usedPercent: 0 }, { usedPercent: 50, windowDurationMins: 60 }] });
    expect(rounded.account).not.toHaveProperty("limits.0.windowDurationMins");
    expect(rounded.account).not.toHaveProperty("limits.1.resetsAt");
  });

  it("leaves out an email or workspace name that is not text, is empty, has a control character, or is too long; never repairs one", async () => {
    for (const bad of [null, 7, "", "   ", "name\u001b[31m@example.com", "name\u0000@example.com", "name​@example.com", "a b", "x".repeat(ACCOUNT_TEXT_MAX + 1)]) {
      const { account, error } = await chatgpt({ email: bad, workspaceName: bad });
      expect(error, JSON.stringify(bad)).toBeUndefined();
      expect(account, JSON.stringify(bad)).not.toHaveProperty("email");
      expect(account, JSON.stringify(bad)).not.toHaveProperty("organization");
    }
    expect((await chatgpt({ email: "x".repeat(ACCOUNT_TEXT_MAX) })).account).toHaveProperty("email", "x".repeat(ACCOUNT_TEXT_MAX));
  });

  it("cuts a long plan, refuses one with a control character, and leaves out upstream's catch-all `unknown`", async () => {
    expect((await chatgpt({ planType: "self_serve_business_usage_based" })).account).toHaveProperty("plan", `${"self_serve_business_usage_based".slice(0, PLAN_TEXT_MAX - 1)}…`);
    for (const plan of ["unknown", "plus\u001b[2J", null, 3]) expect((await chatgpt({ planType: plan })).account, JSON.stringify(plan)).not.toHaveProperty("plan");
  });

  it("is checked with `search`, not the global pattern's `test`, so one value cannot change the answer for the next", () => {
    expect(["a\u0007", "a\u0007", "ok", "a\u0007", "ok"].map(visibleText)).toEqual([undefined, undefined, "ok", undefined, "ok"]);
  });

  it("fails at the deadline when Codex does not answer, and stops the child", async () => {
    const child = accountServer(undefined, "none");
    child.exitOnStdinEnd = false;
    const { error } = await read(child, { deadlineMs: 50 });
    expect(error).toEqual(new AppServerError("E_TIMEOUT"));
    expect(child.signals).toContain("SIGTERM");
  });

  it("stops the child at once when the signal is aborted, and starts nothing when it already was", async () => {
    const child = accountServer(undefined, "none");
    const controller = new AbortController();
    const pending = read(child, { signal: controller.signal, deadlineMs: 5000 });
    await new Promise<void>((resolve) => { const wait = (): void => { if (child.received.some((message) => message.method === "account/rateLimits/read")) resolve(); else setImmediate(wait); }; wait(); });
    controller.abort();
    expect((await pending).error).toEqual(new AppServerError("E_ABORTED"));
    expect(child.signals[0]).toBe("SIGTERM");

    const unused = new FakeChild();
    const { error, calls } = await read(unused, { signal: AbortSignal.abort() });
    expect(error).toEqual(new AppServerError("E_ABORTED"));
    expect(calls).toEqual([]);
  });
});
