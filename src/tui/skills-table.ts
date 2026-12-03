import { SKILL_NAME_MAX } from "../inventory/skills-read.js";
import { sourceCell } from "../inventory/skills-view.js";
import type { SkillRow, SkillStateLine } from "../inventory/skills-view.js";
import { cutPieces, plain, trimEnd } from "./mcp-table.js";
import type { Piece } from "./mcp-table.js";
import { GAP, agentLabel } from "./row.js";
import { cellWidth, fit, printable } from "./text.js";

export const SKILLS_HEADER = { skill: "Skill", clis: "CLIs", source: "Source" } as const;

/** The CLIs column in full: `Claude, Codex`. */
const CLIS_WIDTH = cellWidth("Claude, Codex");
/** The Source column in full: `own, synced, built-in`, the longest cell a row can have. */
const SOURCE_WIDTH = cellWidth("own, synced, built-in");
/** The Skill column keeps at least this many cells whenever the line has them, so a name stays useful. */
const MIN_SKILL_WIDTH = 16;

/**
 * Cells of the Skill column for a line `width` cells wide. The CLIs column is fixed; the Skill column takes what the full Source column
 * leaves, up to the longest name that is kept, and never less than 16 cells while the line has them. On a narrow line the Source cell, the
 * last column, is the one that is cut.
 */
export function skillWidth(width: number): number {
  const room = width - CLIS_WIDTH - 2 * GAP.length;
  return Math.max(0, Math.min(SKILL_NAME_MAX, Math.max(room - SOURCE_WIDTH, Math.min(MIN_SKILL_WIDTH, room))));
}

/** The CLIs cell: the labels in provider order, each in its colour, separated by a plain `, `, padded to the column. */
function clisCell(row: SkillRow): Piece[] {
  const pieces = row.agents.flatMap(({ provider }, index): Piece[] => [...(index > 0 ? [plain(", ")] : []), { text: printable(agentLabel(provider)), provider }]);
  const used = pieces.reduce((total, piece) => total + cellWidth(piece.text), 0);
  return [...pieces, plain(" ".repeat(Math.max(0, CLIS_WIDTH - used)))];
}

function tableLine(skill: string, clis: Piece[], source: string, width: number): Piece[] {
  return cutPieces(trimEnd([plain(fit(skill, skillWidth(width))), plain(GAP), ...clis, plain(GAP), plain(source)]), width);
}

/** The column header line, as text. */
export function skillsHeaderLine(width: number): string {
  return tableLine(SKILLS_HEADER.skill, [plain(fit(SKILLS_HEADER.clis, CLIS_WIDTH))], SKILLS_HEADER.source, width).map((piece) => piece.text).join("");
}

/** The pieces of a skill row, never wider than `width`: the name (cut to its column), the CLIs in their colours, and the source labels (cut last). */
export function skillPieces(row: SkillRow, width: number): Piece[] {
  return tableLine(printable(row.name), clisCell(row), sourceCell(row), width);
}

/** The pieces of a fixed state line: a CLI's label in its colour and the fixed text, or a note, cut to `width`. */
export function skillStatePieces(line: SkillStateLine, width: number): Piece[] {
  if (line.kind === "note") return cutPieces([plain(printable(line.text))], width);
  return cutPieces([{ text: printable(agentLabel(line.provider)), provider: line.provider }, plain(`: ${printable(line.text)}`)], width);
}
