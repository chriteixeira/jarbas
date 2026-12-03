import type { Provider } from "../../../../catalog/catalog.js";
import type { SkillSource } from "../../../../inventory/skills/skills-read.js";
import { isMixed, rowSources } from "../../../../inventory/skills/skills-view.js";
import type { SkillRow } from "../../../../inventory/skills/skills-view.js";
import type { ItemTexts } from "../../../components/description.js";

/** What each source label means, as data next to the label: the description bar's line and the popup's paragraph. No per-skill text exists, because no skill file is read. */
export const SOURCE_TEXTS: Record<SkillSource, ItemTexts> = {
  own: {
    short: "A skill in your own skills folder for this CLI, not synced and not built in.",
    details: [
      "A skill in your own skills folder: ~/.claude/skills for Claude Code, and",
      "~/.agents/skills or ~/.codex/skills for Codex. A link to a skill folder",
      "counts too. CLAUDE_CONFIG_DIR and CODEX_HOME can move those folders.",
    ],
  },
  synced: {
    short: "A skill that claude.ai syncs into Claude Code.",
    details: [
      "A skill that claude.ai syncs into ~/.claude/skills/synced. Claude Code",
      "refreshes that folder in the background, so the list can change between",
      "two visits. CLAUDE_CONFIG_DIR can move it.",
    ],
  },
  "built-in": {
    short: "A skill that comes bundled with Codex.",
    details: [
      "A skill that Codex bundles with itself, in ~/.codex/skills/.system. Codex",
      "rewrites that folder, so Jarbas only lists it. CODEX_HOME can move it.",
    ],
  },
};

/** The CLI names of the popup's per-CLI lines. */
const CLI_NAMES: Record<Provider, string> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode" };

/** The description bar's line of a row whose CLIs have it from different places. */
export const MIXED_SHORT = "Different sources in each CLI. Press ? to see which.";

/** The closing paragraph of every popup: what Jarbas did and did not do. */
const CLOSING: readonly string[] = [
  "Jarbas lists the folder name only and checks that a SKILL.md is there. It",
  "never opens a skill file, so it shows no description, and it never changes a",
  "skill.",
];

/**
 * The texts of a row. The bar's line is the source's own line for a row with one source, a fixed sentence naming the labels for a row whose CLIs all
 * have the same several, and `MIXED_SHORT` for a row whose CLIs differ. The popup has, for a mixed row, one line per CLI with its own sources
 * (`Claude Code: synced`), then a blank line, then the paragraph of every source of the row with a blank line between them, and the closing paragraph.
 */
export function skillTexts(row: SkillRow): ItemTexts {
  const sources = rowSources(row);
  const [only] = sources;
  const mixed = isMixed(row);
  const short = mixed ? MIXED_SHORT : sources.length === 1 && only !== undefined ? SOURCE_TEXTS[only].short : `Found as ${sources.join(", ")}. Press ? for what each one means.`;
  const perCli = mixed ? [...row.agents.map((agent) => `${CLI_NAMES[agent.provider]}: ${agent.sources.join(", ")}`), ""] : [];
  return { short, details: [...perCli, ...sources.flatMap((source) => [...SOURCE_TEXTS[source].details, ""]), ...CLOSING] };
}
