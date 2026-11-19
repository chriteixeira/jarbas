import { listSessions } from "@anthropic-ai/claude-agent-sdk";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";
import { catalogEntrySchema } from "../../catalog/catalog.js";
import { cleanText, createClaudeLister, mapClaudeSession, nativeTitle } from "./lister.js";

const ID = "11111111-1111-4111-8111-111111111111";
const MODIFIED = Date.parse("2026-11-17T10:00:00.000Z");
const CREATED = Date.parse("2026-11-16T09:00:00.000Z");

function info(overrides: Partial<SDKSessionInfo> = {}): SDKSessionInfo {
  return { sessionId: ID, summary: "unused", lastModified: MODIFIED, cwd: "/work/app", ...overrides };
}

describe("mapClaudeSession", () => {
  it("maps ID, project, times, branch, and the custom title", () => {
    expect(mapClaudeSession(info({ customTitle: "Fix login", createdAt: CREATED, gitBranch: "feat/login" }))).toEqual({
      provider: "claude-code", nativeSessionId: ID, projectPath: "/work/app", nativeTitle: "Fix login",
      nativeCreatedAt: "2026-11-16T09:00:00.000Z", nativeUpdatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "feat/login",
    });
  });

  it("omits fields the SDK did not report", () => {
    const mapped = mapClaudeSession(info());
    expect(mapped?.nativeTitle).toBeUndefined();
    expect(mapped?.nativeCreatedAt).toBeUndefined();
    expect(mapped?.gitBranch).toBeUndefined();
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
    const mapped = mapClaudeSession(info({ customTitle: "\u{1F600}".repeat(150), gitBranch: "\u{1F600}".repeat(150), createdAt: CREATED }));
    expect(mapped?.nativeTitle?.length).toBeLessThanOrEqual(200);
    const entry = catalogEntrySchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001", provider: "claude-code", nativeSessionId: ID, projectPath: "/work/app", source: "discovered",
      native: { title: mapped?.nativeTitle, updatedAt: mapped?.nativeUpdatedAt, gitBranch: mapped?.gitBranch }, missing: false,
      createdAt: mapped?.nativeUpdatedAt, updatedAt: mapped?.nativeUpdatedAt, archived: false,
    });
    expect(entry.success).toBe(true);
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

describe("cleanText", () => {
  it("removes control sequences and characters, collapses whitespace, and trims", () => {
    expect(cleanText("\u001b[31mred\u001b[0m\u0007 \n\n text‮​")).toBe("red text");
    expect(cleanText("line1 line2\r\nline3")).toBe("line1 line2 line3");
  });

  it("caps at 200 units without splitting a surrogate pair", () => {
    expect(cleanText("a".repeat(250))).toHaveLength(200);
    const capped = cleanText("a".repeat(199) + "\u{1F600}");
    expect(capped).toBe("a".repeat(199));
    expect(cleanText("\u{1F600}".repeat(150))).toBe("\u{1F600}".repeat(100));
  });

  it("returns an empty string when nothing visible is left", () => {
    expect(cleanText(" ​\n\t ")).toBe("");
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

  it("reports the provider as claude-code", () => {
    expect(createClaudeLister(async () => []).provider).toBe("claude-code");
  });
});
