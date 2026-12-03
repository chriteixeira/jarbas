import { describe, expect, it } from "vitest";
import type { Skill, SkillsOfCli, SkillsResult } from "./skills-read.js";
import { SKILLS_TEXTS, isMixed, mergeSkills, rowSources, skillsView, sourceCell } from "./skills-view.js";

const claude = (name: string, source: Skill["source"] = "own"): Skill => ({ provider: "claude-code", name, source });
const codex = (name: string, source: Skill["source"] = "own"): Skill => ({ provider: "codex", name, source });
const read = (skills: Skill[], unreadable = false): SkillsOfCli => ({ state: "read", skills, unreadable });
const result = (c: SkillsOfCli, x: SkillsOfCli): SkillsResult => ({ state: "read", "claude-code": c, codex: x });

describe("mergeSkills", () => {
  it("merges the CLIs by exact name, sorts by name in code unit order, and keeps the CLIs in provider order and the sources of each CLI in the fixed order", () => {
    const rows = mergeSkills([codex("pdf", "built-in"), claude("pdf", "synced"), codex("imagegen", "built-in"), claude("pdf"), claude("Zeta"), claude("alpha"), claude("pdf")]);
    expect(rows).toEqual([
      { name: "Zeta", agents: [{ provider: "claude-code", sources: ["own"] }] },
      { name: "alpha", agents: [{ provider: "claude-code", sources: ["own"] }] },
      { name: "imagegen", agents: [{ provider: "codex", sources: ["built-in"] }] },
      { name: "pdf", agents: [{ provider: "claude-code", sources: ["own", "synced"] }, { provider: "codex", sources: ["built-in"] }] },
    ]);
  });

  it("calls a row mixed when its CLIs do not have the same sources, and shows the labels of every CLI otherwise", () => {
    const [mixed, same, one, several] = mergeSkills([claude("a", "synced"), codex("a"), claude("b"), codex("b"), claude("c", "synced"), claude("d"), claude("d", "synced"), codex("d"), codex("d", "synced")]);
    if (!mixed || !same || !one || !several) throw new Error("rows missing");
    expect([mixed, same, one, several].map((row) => [isMixed(row), sourceCell(row)])).toEqual([[true, "mixed"], [false, "own"], [false, "synced"], [false, "own, synced"]]);
    expect(rowSources(mixed)).toEqual(["own", "synced"]);
  });

  it("does not merge names that differ in case or by one character", () => {
    expect(mergeSkills([claude("pdf"), codex("PDF"), codex("pdf2")]).map((row) => row.name)).toEqual(["PDF", "pdf", "pdf2"]);
  });
});

describe("skillsView", () => {
  it("says `checking` before the probe answers, and the not-checked line when no CLI is allowed", () => {
    expect(skillsView(undefined)).toEqual({ rows: [], states: [{ kind: "note", text: SKILLS_TEXTS.checking }] });
    expect(skillsView({ state: "not-checked" })).toEqual({ rows: [], states: [{ kind: "note", text: SKILLS_TEXTS.notChecked }] });
  });

  it("says there are none when both CLIs were read and neither has a skill", () => {
    expect(skillsView(result(read([]), read([])))).toEqual({ rows: [], states: [{ kind: "note", text: SKILLS_TEXTS.none }] });
  });

  it("shows the rows and then one fixed line for each CLI that is not checked or could not be listed, Claude Code first", () => {
    const view = skillsView(result({ state: "off" }, read([codex("imagegen", "built-in")], true)));
    expect(view.rows.map((row) => row.name)).toEqual(["imagegen"]);
    expect(view.states).toEqual([{ kind: "state", provider: "claude-code", text: SKILLS_TEXTS.off }, { kind: "state", provider: "codex", text: SKILLS_TEXTS.unreadable }]);
  });

  it("shows only the line of a CLI that is unusable when the other has no skills, and no `none` line", () => {
    expect(skillsView(result(read([]), read([], true)))).toEqual({ rows: [], states: [{ kind: "state", provider: "codex", text: SKILLS_TEXTS.unreadable }] });
  });
});
