import { providerSchema } from "../../catalog/catalog.js";
import type { Provider } from "../../catalog/catalog.js";
import { byCodeUnit } from "../../text.js";
import { SKILLS_PROVIDERS } from "./skills-read.js";
import type { Skill, SkillSource, SkillsResult } from "./skills-read.js";
import { STATE_TEXTS } from "../state-line.js";
import type { StateLine } from "../state-line.js";

/** The fixed lines of the Skills area that are not skills. Each is at most 78 characters (the per-CLI ones with the agent label in front). */
export const SKILLS_TEXTS = {
  notChecked: "Skills: not checked. Check a CLI and Read skills in Settings.",
  none: "No skills found.",
  ...STATE_TEXTS,
} as const;

/** The order of the source labels in a row: the user's own first, then the synced ones, then the bundled ones. */
const SOURCE_ORDER: readonly SkillSource[] = ["own", "synced", "built-in"];

/** One CLI that has a skill, and the sources it has it from (in `SOURCE_ORDER`). */
export interface SkillAgent {
  provider: Provider;
  sources: SkillSource[];
}

/** One skill name, merged across the CLIs that have it, with the sources kept per CLI. */
export interface SkillRow {
  name: string;
  /** The CLIs that have the skill, in provider order. */
  agents: SkillAgent[];
}

/** The Source cell of a row whose CLIs do not have the same sources. */
const MIXED_SOURCE = "mixed";

/** Every source label of the row, once, in `SOURCE_ORDER`. */
export function rowSources(row: SkillRow): SkillSource[] {
  return SOURCE_ORDER.filter((source) => row.agents.some((agent) => agent.sources.includes(source)));
}

/** True when the CLIs of the row do not all have the same set of sources. */
export function isMixed(row: SkillRow): boolean {
  const [first, ...rest] = row.agents;
  return first !== undefined && rest.some((agent) => agent.sources.join() !== first.sources.join());
}

/** The Source cell: the labels when every CLI of the row has the same ones, `mixed` when they differ. */
export function sourceCell(row: SkillRow): string {
  return isMixed(row) ? MIXED_SOURCE : rowSources(row).join(", ");
}

/** What the Skills area draws: the skill rows (selectable), then the fixed state lines. */
export interface SkillsView {
  rows: SkillRow[];
  states: StateLine[];
}

/**
 * The skills of every CLI, one row per name. Skills are the same skill when their cleaned, cut names are equal (nothing else is looked at, and
 * nothing else exists on a skill to look at). The CLIs of a row follow the fixed provider order, the sources of each CLI the fixed source order,
 * and the rows are sorted by name in code unit order. Built from scratch from the provider, the name, and the source of each skill.
 */
export function mergeSkills(skills: readonly Skill[]): SkillRow[] {
  const byName = new Map<string, SkillRow>();
  for (const skill of skills) {
    const row = byName.get(skill.name) ?? { name: skill.name, agents: [] };
    byName.set(skill.name, row);
    let agent = row.agents.find((candidate) => candidate.provider === skill.provider);
    if (agent === undefined) {
      agent = { provider: skill.provider, sources: [] };
      row.agents.push(agent);
    }
    if (!agent.sources.includes(skill.source)) agent.sources.push(skill.source);
  }
  const rows = [...byName.values()];
  for (const row of rows) {
    // The CLIs of a row follow the provider order (`providerSchema.options`), the same as the CLI table on Home.
    row.agents.sort((a, b) => providerSchema.options.indexOf(a.provider) - providerSchema.options.indexOf(b.provider));
    for (const agent of row.agents) agent.sources.sort((a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b));
  }
  return rows.sort((a, b) => byCodeUnit(a.name, b.name));
}

const note = (text: string): SkillsView => ({ rows: [], states: [{ kind: "note", text }] });

/**
 * The Skills area from what the probe reported: the skill rows (merged across the CLIs), then one fixed line for each CLI that is not checked or
 * whose folder could not be listed, Claude Code first. With no line at all the area says so in one line. Not set yet is `checking`.
 */
export function skillsView(result: SkillsResult | undefined): SkillsView {
  if (result === undefined) return note(SKILLS_TEXTS.checking);
  if (result.state === "not-checked") return note(SKILLS_TEXTS.notChecked);
  const rows = mergeSkills(SKILLS_PROVIDERS.flatMap((provider) => { const cli = result[provider]; return cli.state === "read" ? cli.skills : []; }));
  const states = SKILLS_PROVIDERS.flatMap((provider): StateLine[] => {
    const cli = result[provider];
    if (cli.state === "off") return [{ kind: "state", provider, text: SKILLS_TEXTS.off }];
    return cli.unreadable ? [{ kind: "state", provider, text: SKILLS_TEXTS.unreadable }] : [];
  });
  return rows.length === 0 && states.length === 0 ? note(SKILLS_TEXTS.none) : { rows, states };
}
