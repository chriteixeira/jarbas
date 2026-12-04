import type { SkillRow } from "../../../../inventory/skills/skills-view.js";
import { AreaScreen } from "../area-screen.js";
import type { AreaScreenProps, AreaSpec } from "../area-screen.js";
import { skillsHeaderLine, skillPieces } from "./skills-table.js";
import { skillTexts } from "./skills-texts.js";
import { printable } from "../../../../text.js";

export type SkillsScreenProps = AreaScreenProps<SkillRow>;

const SKILLS_AREA: AreaSpec<SkillRow> = {
  title: "Skills",
  noun: "skill",
  header: skillsHeaderLine,
  pieces: skillPieces,
  item: (row) => ({ label: printable(row.name), texts: skillTexts(row) }),
};

/**
 * The Skills area: the user-level skills of Claude Code and Codex, folder names only, in the shared inventory screen (`AreaScreen`). The
 * description bar says where the selected skill comes from and `?` opens the longer text.
 */
export function SkillsScreen(props: SkillsScreenProps) {
  return <AreaScreen area={SKILLS_AREA} {...props} />;
}
