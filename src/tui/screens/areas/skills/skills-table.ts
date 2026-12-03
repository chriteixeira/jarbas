import { SKILL_NAME_MAX } from "../../../../inventory/skills/skills-read.js";
import { sourceCell } from "../../../../inventory/skills/skills-view.js";
import type { SkillRow } from "../../../../inventory/skills/skills-view.js";
import { agentPiece, nameColumnWidth, piecesText, plain, tableLine } from "../../../components/pieces.js";
import type { Piece } from "../../../components/pieces.js";
import { cellWidth, fit, printable } from "../../../../text.js";

const SKILLS_HEADER = { skill: "Skill", clis: "CLIs", source: "Source" } as const;

/** The CLIs column in full: `Claude, Codex`. */
const CLIS_WIDTH = cellWidth("Claude, Codex");
/** The Source column in full: `own, synced, built-in`, the longest cell a row can have. */
const SOURCE_WIDTH = cellWidth("own, synced, built-in");

/**
 * Cells of the Skill column for a line `width` cells wide (`nameColumnWidth`: the CLIs column is fixed, the full Source column is kept if it
 * can be). On a narrow line the Source cell, the last column, is the one that is cut.
 */
export const skillWidth = (width: number): number => nameColumnWidth(width, CLIS_WIDTH, SOURCE_WIDTH, SKILL_NAME_MAX);

/** The CLIs cell: the labels in provider order, each in its colour, separated by a plain `, `, padded to the column. */
function clisCell(row: SkillRow): Piece[] {
  const pieces = row.agents.flatMap(({ provider }, index): Piece[] => [...(index > 0 ? [plain(", ")] : []), agentPiece(provider)]);
  const used = pieces.reduce((total, piece) => total + cellWidth(piece.text), 0);
  return [...pieces, plain(" ".repeat(Math.max(0, CLIS_WIDTH - used)))];
}

const skillLine = (skill: string, clis: Piece[], source: string, width: number): Piece[] => tableLine(skill, skillWidth(width), clis, [plain(source)], width);

/** The column header line, as text. */
export function skillsHeaderLine(width: number): string {
  return piecesText(skillLine(SKILLS_HEADER.skill, [plain(fit(SKILLS_HEADER.clis, CLIS_WIDTH))], SKILLS_HEADER.source, width));
}

/** The pieces of a skill row, never wider than `width`: the name (cut to its column), the CLIs in their colours, and the source labels (cut last). */
export function skillPieces(row: SkillRow, width: number): Piece[] {
  return skillLine(printable(row.name), clisCell(row), sourceCell(row), width);
}
