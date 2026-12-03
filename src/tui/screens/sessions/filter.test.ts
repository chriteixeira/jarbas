import { describe, expect, it } from "vitest";
import { entry } from "../../../../test/tui-fixtures.js";
import { visibleEntries } from "./filter.js";
import { agentLabel } from "../../lib/row.js";

const all = { query: "", showArchived: false };
const titles = (entries: ReturnType<typeof visibleEntries>): (string | undefined)[] => entries.map((item) => item.title);

describe("visibleEntries", () => {
  it("hides missing sessions, also when archived ones are shown", () => {
    const shown = visibleEntries([entry({ title: "Here" }), entry({ title: "Gone", missing: true })], { ...all, showArchived: true });
    expect(titles(shown)).toEqual(["Here"]);
  });

  it("hides archived sessions by default", () => {
    expect(titles(visibleEntries([entry({ title: "Open" }), entry({ title: "Old", archived: true })], all))).toEqual(["Open"]);
  });

  it("shows archived sessions when showArchived is true", () => {
    const shown = visibleEntries([entry({ title: "Open" }), entry({ title: "Old", archived: true })], { ...all, showArchived: true });
    expect(titles(shown).sort()).toEqual(["Old", "Open"]);
  });

  it("matches the query against the title, ignoring case", () => {
    const shown = visibleEntries([entry({ title: "Fix Login" }), entry({ title: "Docs" })], { ...all, query: "fIX lo" });
    expect(titles(shown)).toEqual(["Fix Login"]);
  });

  it("matches the native title when there is no user title", () => {
    const shown = visibleEntries([entry({ native: { updatedAt: "2026-11-17T10:00:00.000Z", title: "Native name" } }), entry({ title: "Other" })], { ...all, query: "native" });
    expect(shown).toHaveLength(1);
    expect(shown[0]?.native?.title).toBe("Native name");
  });

  it("matches the query against the project folder name, the branch, and the provider", () => {
    const entries = [
      entry({ title: "A", projectPath: "/work/shop" }),
      entry({ title: "B", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "feature/Payments" } }),
      entry({ title: "C", provider: "codex" }),
    ];
    expect(titles(visibleEntries(entries, { ...all, query: "SHOP" }))).toEqual(["A"]);
    expect(titles(visibleEntries(entries, { ...all, query: "payments" }))).toEqual(["B"]);
    expect(titles(visibleEntries(entries, { ...all, query: "codex" }))).toEqual(["C"]);
  });

  it("matches the branch of a Codex session too, since it is stored for both providers", () => {
    const entries = [entry({ title: "A", provider: "codex", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "release/9" } }), entry({ title: "B" })];
    expect(titles(visibleEntries(entries, { ...all, query: "RELEASE/9" }))).toEqual(["A"]);
  });

  it("matches the branch when it is `HEAD`, as stored, not the word detached", () => {
    const entries = [entry({ title: "A", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "HEAD" } })];
    expect(titles(visibleEntries(entries, { ...all, query: "head" }))).toEqual(["A"]);
    expect(visibleEntries(entries, { ...all, query: "detached" })).toEqual([]);
  });

  it("does not match the query against the full project path", () => {
    const entries = [entry({ title: "A", projectPath: "/Users/someone/secret/app" })];
    expect(visibleEntries(entries, { ...all, query: "secret" })).toEqual([]);
    expect(visibleEntries(entries, { ...all, query: "/app" })).toEqual([]);
  });

  it("does not match the session ID or the catalog ID", () => {
    const item = entry({ title: "A", nativeSessionId: "abc-native" });
    expect(visibleEntries([item], { ...all, query: "abc-native" })).toEqual([]);
    expect(visibleEntries([item], { ...all, query: item.id })).toEqual([]);
  });

  it("sorts by last activity, newest first, using the native time before the catalog time", () => {
    const entries = [
      entry({ title: "Old", native: { updatedAt: "2026-01-01T00:00:00.000Z" } }),
      entry({ title: "Manual", native: undefined, updatedAt: "2026-06-01T00:00:00.000Z" }),
      entry({ title: "New", native: { updatedAt: "2026-11-20T00:00:00.000Z" } }),
    ];
    expect(titles(visibleEntries(entries, all))).toEqual(["New", "Manual", "Old"]);
  });

  it("does not change the array it was given", () => {
    const entries = [entry({ title: "Old", native: { updatedAt: "2026-01-01T00:00:00.000Z" } }), entry({ title: "New", native: { updatedAt: "2026-11-20T00:00:00.000Z" } })];
    visibleEntries(entries, all);
    expect(titles(entries)).toEqual(["Old", "New"]);
  });

  it("matches the stored provider name, ignoring case", () => {
    const sessions = [entry({ title: "One", provider: "claude-code" }), entry({ title: "Two", provider: "codex" })];
    expect(titles(visibleEntries(sessions, { ...all, query: "CLAUDE-CODE" }))).toEqual(["One"]);
  });

  it.each(["claude-code", "codex", "opencode"] as const)("finds a %s session by the agent label shown for it, because the label is part of the provider name", (provider) => {
    const shown = visibleEntries([entry({ title: "One", provider }), entry({ title: "Other", provider: provider === "codex" ? "opencode" : "codex" })], { ...all, query: agentLabel(provider) });
    expect(titles(shown)).toEqual(["One"]);
  });

  describe("with a scope folder", () => {
    const entries = [
      entry({ title: "Exact", projectPath: "/a/proj" }),
      entry({ title: "Nested", projectPath: "/a/proj/src" }),
      entry({ title: "Sibling", projectPath: "/a/proj-2" }),
      entry({ title: "Parent", projectPath: "/a" }),
      entry({ title: "Elsewhere", projectPath: "/b/proj" }),
    ];
    const inFolder = (folder: string | undefined, rest = {}): (string | undefined)[] =>
      titles(visibleEntries(entries, { ...all, folder, ...rest })).sort();

    it("keeps the folder itself and what is below it, not a sibling that shares the name start", () => {
      expect(inFolder("/a/proj")).toEqual(["Exact", "Nested"]);
    });

    it("shows everything when there is no folder", () => {
      expect(inFolder(undefined)).toEqual(["Elsewhere", "Exact", "Nested", "Parent", "Sibling"]);
    });

    it("shows everything below the root folder", () => {
      expect(inFolder("/")).toEqual(["Elsewhere", "Exact", "Nested", "Parent", "Sibling"]);
    });

    it("combines with the search, the archived toggle, and the hidden missing sessions", () => {
      const more = [
        ...entries,
        entry({ title: "Old nested", projectPath: "/a/proj/old", archived: true }),
        entry({ title: "Gone nested", projectPath: "/a/proj/gone", missing: true }),
      ];
      const shown = (options: Partial<Parameters<typeof visibleEntries>[1]>): (string | undefined)[] =>
        titles(visibleEntries(more, { ...all, folder: "/a/proj", ...options })).sort();
      expect(shown({})).toEqual(["Exact", "Nested"]);
      expect(shown({ showArchived: true })).toEqual(["Exact", "Nested", "Old nested"]);
      expect(shown({ query: "nest" })).toEqual(["Nested"]);
      expect(shown({ showArchived: true, query: "nest" })).toEqual(["Nested", "Old nested"]);
    });
  });
});
