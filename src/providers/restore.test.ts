import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLAUDE_RESTORE_RULES, claudeProjectKey } from "./claude/restore.js";
import { providerRestoreSources } from "./restore.js";

const HOME = "/fake/home";

describe("restore rules", () => {
  it("only Claude Code can be restored, into the root its backup reads from", () => {
    expect(providerRestoreSources(HOME)).toEqual([{ id: "claude-code", root: path.join(HOME, ".claude"), rules: CLAUDE_RESTORE_RULES }]);
  });

  it("names a Claude Code project folder by its working folder, with every character but an ASCII letter or digit as -", () => {
    expect(claudeProjectKey("/Users/me/work/my_app.v2")).toBe("-Users-me-work-my-app-v2");
    expect(claudeProjectKey("/tmp/caf\u00e9 \u{1F600}")).toBe("-tmp-caf----");
  });

  it("cuts a project folder name over 200 characters and adds the hash of the whole folder (value from the bundled Agent SDK code)", () => {
    const folder = `/${"a".repeat(250)}`;
    expect(claudeProjectKey(folder)).toBe(`-${"a".repeat(199)}-feo44x`);
    expect(claudeProjectKey(`/${"a".repeat(199)}`)).toHaveLength(200);
  });

  it("takes a transcript named by a session id as a session, and nothing else", () => {
    const id = "0b8e2f4c-7d1a-4c3e-9f2b-1a2b3c4d5e6f";
    expect(CLAUDE_RESTORE_RULES.sessionOf(`${id}.jsonl`)).toBe(id);
    for (const name of [id, `${id}.json`, "agent-a1.jsonl", "../x.jsonl", ".jsonl"]) expect(CLAUDE_RESTORE_RULES.sessionOf(name), name).toBeUndefined();
  });
});
