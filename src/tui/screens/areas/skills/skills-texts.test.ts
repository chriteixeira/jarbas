import { describe, expect, it } from "vitest";
import type { SkillAgent, SkillRow } from "../../../../inventory/skills/skills-view.js";
import { MIXED_SHORT, SOURCE_TEXTS, skillTexts } from "./skills-texts.js";

const row = (agents: SkillAgent[]): SkillRow => ({ name: "pdf", agents });
const CLOSING = [
  "Jarbas lists the folder name only and checks that a SKILL.md is there. It",
  "never opens a skill file, so it shows no description, and it never changes a",
  "skill.",
];

describe("skillTexts", () => {
  it("says, for a row whose CLIs have different sources, so in one fixed line, and lists each CLI with its own sources in the popup, then the paragraph of every source", () => {
    expect(MIXED_SHORT).toBe("Different sources in each CLI. Press ? to see which.");
    const texts = skillTexts(row([{ provider: "claude-code", sources: ["synced"] }, { provider: "codex", sources: ["own", "built-in"] }]));
    expect(texts.short).toBe(MIXED_SHORT);
    expect(texts.details).toEqual([
      "Claude Code: synced", "Codex: own, built-in", "",
      ...SOURCE_TEXTS.own.details, "", ...SOURCE_TEXTS.synced.details, "", ...SOURCE_TEXTS["built-in"].details, "",
      ...CLOSING,
    ]);
  });

  it("gives a row with one source that source's line and paragraph, and a row whose CLIs all have the same several sources one fixed sentence", () => {
    const own = skillTexts(row([{ provider: "claude-code", sources: ["own"] }, { provider: "codex", sources: ["own"] }]));
    expect(own.short).toBe(SOURCE_TEXTS.own.short);
    expect(own.details).toEqual([...SOURCE_TEXTS.own.details, "", ...CLOSING]);
    const several = skillTexts(row([{ provider: "claude-code", sources: ["own", "synced"] }]));
    expect(several.short).toBe("Found as own, synced. Press ? for what each one means.");
    expect(several.details).toEqual([...SOURCE_TEXTS.own.details, "", ...SOURCE_TEXTS.synced.details, "", ...CLOSING]);
  });

  it("does not state a folder as fixed: the details name the variables that move them", () => {
    expect(SOURCE_TEXTS.own.details.join(" ")).toContain("CLAUDE_CONFIG_DIR and CODEX_HOME can move those folders");
    expect(SOURCE_TEXTS.synced.details.join(" ")).toContain("CLAUDE_CONFIG_DIR can move it");
    expect(SOURCE_TEXTS["built-in"].details.join(" ")).toContain("CODEX_HOME can move it");
  });
});
