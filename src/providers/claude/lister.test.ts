import { getSessionInfo, listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";
import { catalogEntrySchema } from "../../catalog/catalog.js";
import { createClaudeLister, mapClaudeSession, nativeTitle, sessionExists, sessionSize } from "./lister.js";

const ID = "11111111-1111-4111-8111-111111111111";
const MODIFIED = Date.parse("2026-11-17T10:00:00.000Z");
const CREATED = Date.parse("2026-11-16T09:00:00.000Z");

function info(overrides: Partial<SDKSessionInfo> = {}): SDKSessionInfo {
  return { sessionId: ID, summary: "unused", lastModified: MODIFIED, cwd: "/work/app", ...overrides };
}

describe("mapClaudeSession", () => {
  it("maps ID, project, times, branch, and the custom title", () => {
    expect(mapClaudeSession(info({ customTitle: "Fix login", createdAt: CREATED, gitBranch: "feat/login", fileSize: 1468006 }))).toEqual({
      provider: "claude-code", nativeSessionId: ID, projectPath: "/work/app", nativeTitle: "Fix login",
      nativeCreatedAt: "2026-11-16T09:00:00.000Z", nativeUpdatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "feat/login", sizeBytes: 1468006,
    });
  });

  it("omits fields the SDK did not report", () => {
    const mapped = mapClaudeSession(info());
    expect(mapped?.nativeTitle).toBeUndefined();
    expect(mapped?.nativeCreatedAt).toBeUndefined();
    expect(mapped?.gitBranch).toBeUndefined();
    expect(mapped?.sizeBytes).toBeUndefined();
  });

  it.each([NaN, Infinity, -Infinity, -1, 1.5, 2 ** 53])("ignores an unusable file size %s but keeps the session", (fileSize) => {
    const mapped = mapClaudeSession(info({ fileSize }));
    expect(mapped?.nativeSessionId).toBe(ID);
    expect(mapped?.sizeBytes).toBeUndefined();
  });

  it.each([undefined, "", "relative/path", "bad\u001b[31m/path", "/bad\npath"])("skips a session whose cwd is %j", (cwd) => {
    expect(mapClaudeSession(info({ cwd }))).toBeUndefined();
  });

  it.each(["", " ", "-resume", " padded", "bad\nid", "bad‮id", "x".repeat(513)])("skips an invalid session ID %j", (sessionId) => {
    expect(mapClaudeSession(info({ sessionId }))).toBeUndefined();
  });

  it.each([NaN, Infinity, 8.64e15, -8.64e15])("skips a session with an unusable modified time %s", (lastModified) => {
    expect(mapClaudeSession(info({ lastModified }))).toBeUndefined();
  });

  it("drops an unusable creation time but keeps the session", () => {
    expect(mapClaudeSession(info({ createdAt: 8.64e15 }))?.nativeCreatedAt).toBeUndefined();
  });

  it("produces fields that the catalog schema accepts, even for a long emoji title", () => {
    const mapped = mapClaudeSession(info({ customTitle: "\u{1F600}".repeat(150), gitBranch: "\u{1F600}".repeat(150), createdAt: CREATED, fileSize: 4096 }));
    expect(mapped?.nativeTitle?.length).toBeLessThanOrEqual(200);
    const entry = catalogEntrySchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001", provider: "claude-code", nativeSessionId: ID, projectPath: "/work/app", source: "discovered",
      native: { title: mapped?.nativeTitle, updatedAt: mapped?.nativeUpdatedAt, gitBranch: mapped?.gitBranch, sizeBytes: mapped?.sizeBytes }, missing: false,
      createdAt: mapped?.nativeUpdatedAt, updatedAt: mapped?.nativeUpdatedAt, archived: false,
    });
    expect(entry.success).toBe(true);
  });
});

describe("sessionSize", () => {
  it.each([[0, 0], [1, 1], [1468006, 1468006], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]])("keeps the whole size %s", (input, expected) => {
    expect(sessionSize(input)).toBe(expected);
  });

  it.each([NaN, Infinity, -Infinity, -1, -0.5, 0.5, 1.5, 2 ** 53, "12", null, undefined, {}])("ignores %s", (input) => {
    expect(sessionSize(input)).toBeUndefined();
  });
});

describe("nativeTitle", () => {
  it("uses the custom title, which the SDK also fills with Claude's own generated title", () => {
    expect(nativeTitle(info({ customTitle: "  Fix   login\tflow ", summary: "Fix login flow" }))).toBe("Fix login flow");
  });

  it("drops a title equal to the first prompt", () => {
    expect(nativeTitle(info({ customTitle: "Fix the login bug", firstPrompt: "Fix the login bug" }))).toBeUndefined();
  });

  it("drops a title that is a prefix of the first prompt", () => {
    expect(nativeTitle(info({ customTitle: "Fix the login", firstPrompt: "Fix the login bug in the callback" }))).toBeUndefined();
  });

  it("drops a title that extends the first prompt", () => {
    expect(nativeTitle(info({ customTitle: "Fix the login bug in the callback", firstPrompt: "Fix the login" }))).toBeUndefined();
  });

  it("compares ignoring case, repeated whitespace, and a trailing ellipsis", () => {
    expect(nativeTitle(info({ customTitle: "FIX  the login\u2026", firstPrompt: "fix the\nlogin bug" }))).toBeUndefined();
    expect(nativeTitle(info({ customTitle: "Fix the login...", firstPrompt: "Fix the login bug" }))).toBeUndefined();
  });

  it("keeps a genuinely different title", () => {
    expect(nativeTitle(info({ customTitle: "Auth refactor", firstPrompt: "Fix the login bug" }))).toBe("Auth refactor");
  });

  it("keeps the title when no first prompt is reported", () => {
    expect(nativeTitle(info({ customTitle: "Auth refactor" }))).toBe("Auth refactor");
  });

  it("ignores the summary, even when it differs from the first prompt and no custom title exists", () => {
    expect(nativeTitle(info({ summary: "Now add tests for it", firstPrompt: "Fix the login bug" }))).toBeUndefined();
    expect(nativeTitle(info({ summary: "A fine looking summary" }))).toBeUndefined();
  });

  it("falls back to no title when the custom title is empty after cleaning", () => {
    expect(nativeTitle(info({ customTitle: " ​\u0007 ", summary: "Something" }))).toBeUndefined();
  });

  it("never stores the first prompt, even when no title exists", () => {
    const mapped = mapClaudeSession(info({ summary: "secret prompt text", firstPrompt: "secret prompt text", customTitle: "secret prompt" }));
    expect(JSON.stringify(mapped)).not.toContain("secret prompt");
  });
});

describe("createClaudeLister", () => {
  it("calls the SDK function with includeProgrammatic false and no directory, and counts skipped sessions", async () => {
    const list = vi.fn(async () => [info(), info({ sessionId: "other", cwd: undefined }), info({ sessionId: "-bad" })]);
    const result = await createClaudeLister(list).list();
    expect(list).toHaveBeenCalledExactlyOnceWith({ includeProgrammatic: false });
    expect(result.sessions.map((session) => session.nativeSessionId)).toEqual([ID]);
    expect(result.skipped).toBe(2);
    expect(result.skippedIds).toEqual(["other"]);
  });

  it("propagates a listing error", async () => {
    await expect(createClaudeLister(async () => { throw new Error("sdk exploded"); }).list()).rejects.toThrow("sdk exploded");
  });

  it("defaults to the SDK function with exactly includeProgrammatic false (the SDK is mocked in tests)", async () => {
    vi.mocked(listSessions).mockResolvedValueOnce([info()]);
    const result = await createClaudeLister().list();
    expect(vi.mocked(listSessions)).toHaveBeenLastCalledWith({ includeProgrammatic: false });
    expect(result.sessions).toHaveLength(1);
  });

  it("detects the claude program on the injected PATH, and does not need it to list", async () => {
    const lister = createClaudeLister(async () => [info()], { env: { PATH: "/a:/b" }, isExecutable: async (file) => file === "/b/claude" });
    expect(await lister.detect()).toEqual({ cli: "found", path: "/b/claude" });
    expect(lister.needsCli).toBeUndefined();
    const missing = createClaudeLister(async () => [info()], { env: { PATH: "/a" }, isExecutable: async () => false });
    expect(await missing.detect()).toEqual({ cli: "not-found" });
    expect((await missing.list()).sessions).toHaveLength(1);
  });

  it("reports the provider as claude-code", () => {
    expect(createClaudeLister(async () => []).provider).toBe("claude-code");
  });
});

describe("createClaudeLister archived sessions", () => {
  it("does not import a natively archived session, and reports its ID so an existing entry is not marked missing", async () => {
    const list = async () => [info({ archived: true }), info({ sessionId: "22222222-2222-4222-8222-222222222222", archived: false }), info({ sessionId: "33333333-3333-4333-8333-333333333333" })];
    const result = await createClaudeLister(list).list();
    expect(result.sessions.map((session) => session.nativeSessionId)).toEqual(["22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"]);
    expect(result.skippedIds).toEqual([ID]);
    expect(result.skipped).toBe(0);
  });

  it("reports an archived session with an unusable project path by ID too, and never one with an invalid ID", async () => {
    const result = await createClaudeLister(async () => [info({ archived: true, cwd: undefined }), info({ sessionId: "-bad", archived: true })]).list();
    expect(result.sessions).toEqual([]);
    expect(result.skippedIds).toEqual([ID]);
    expect(result.skipped).toBe(0);
  });

  it("still asks the SDK for exactly the same listing: it has no option for archived sessions", async () => {
    const list = vi.fn(async () => [info({ archived: true })]);
    await createClaudeLister(list).list();
    expect(list).toHaveBeenCalledExactlyOnceWith({ includeProgrammatic: false });
  });
});

describe("sessionExists", () => {
  it("is true when the lookup in the project directory finds the session, without a second lookup", async () => {
    const lookup = vi.fn(async () => info());
    expect(await sessionExists(lookup, ID, "/work/app")).toBe(true);
    expect(lookup).toHaveBeenCalledExactlyOnceWith(ID, { dir: "/work/app" });
  });

  it("looks in every project directory when the project directory has nothing, and is true when that finds it", async () => {
    const lookup = vi.fn(async (_id: string, options?: { dir?: string }) => (options?.dir === undefined ? info() : undefined));
    expect(await sessionExists(lookup, ID, "/work/app")).toBe(true);
    expect(lookup.mock.calls).toEqual([[ID, { dir: "/work/app" }], [ID]]);
  });

  it("is false only when both lookups find nothing", async () => {
    const lookup = vi.fn(async () => undefined);
    expect(await sessionExists(lookup, ID, "/work/app")).toBe(false);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("propagates a lookup error, so that the caller can treat it as unknown", async () => {
    await expect(sessionExists(async () => { throw new Error("sdk exploded"); }, ID, "/work/app")).rejects.toThrow("sdk exploded");
  });

  it("is on the Claude lister, uses the injected lookup, and returns only a boolean", async () => {
    const lookup = vi.fn(async () => info({ customTitle: "secret title", firstPrompt: "secret prompt" }));
    const lister = createClaudeLister(async () => [], {}, lookup);
    expect(await lister.exists?.(ID, "/work/app")).toBe(true);
    expect(lookup).toHaveBeenCalledExactlyOnceWith(ID, { dir: "/work/app" });
  });

  it("defaults to the SDK lookup (the SDK is mocked in tests)", async () => {
    vi.mocked(getSessionInfo).mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
    expect(await createClaudeLister().exists?.(ID, "/work/app")).toBe(false);
    expect(vi.mocked(getSessionInfo).mock.calls.slice(-2)).toEqual([[ID, { dir: "/work/app" }], [ID]]);
  });
});
