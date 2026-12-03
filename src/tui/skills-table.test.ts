import { describe, expect, it } from "vitest";
import type { Provider } from "../catalog/catalog.js";
import type { SkillSource } from "../inventory/skills-read.js";
import type { SkillAgent, SkillRow } from "../inventory/skills-view.js";
import { piecesText } from "./mcp-table.js";
import { skillPieces, skillStatePieces, skillWidth, skillsHeaderLine } from "./skills-table.js";
import { cellWidth } from "../text.js";

interface Options { name?: string; providers?: Provider[]; sources?: SkillSource[]; agents?: SkillAgent[] }
const row = ({ name = "pdf", providers = ["claude-code"], sources = ["synced"], agents }: Options = {}): SkillRow => ({ name, agents: agents ?? providers.map((provider) => ({ provider, sources })) });
const text = (item: SkillRow, width: number): string => piecesText(skillPieces(item, width));

describe("Skills table", () => {
  it("draws the header and a row in aligned columns at 76 cells: Skill (38), CLIs (13), Source", () => {
    expect(skillsHeaderLine(76)).toBe(`${"Skill".padEnd(40)}${"CLIs".padEnd(15)}Source`);
    expect(text(row({ providers: ["claude-code", "codex"], sources: ["own"] }), 76)).toBe(`${"pdf".padEnd(40)}${"Claude, Codex".padEnd(15)}own`);
    expect(text(row({ name: "imagegen", providers: ["codex"], sources: ["built-in"] }), 76)).toBe(`${"imagegen".padEnd(40)}${"Codex".padEnd(15)}built-in`);
  });

  it("shows every label a row has, in the order it was given: own, synced, built-in", () => {
    expect(text(row({ providers: ["claude-code", "codex"], sources: ["own", "synced", "built-in"] }), 76)).toMatch(/Claude, Codex {2}own, synced, built-in$/);
  });

  it("shows `mixed` in the Source cell when the CLIs of a row have different sources, and the labels when they all have the same", () => {
    const mixed = row({ agents: [{ provider: "claude-code", sources: ["synced"] }, { provider: "codex", sources: ["own"] }] });
    expect(text(mixed, 76)).toBe(`${"pdf".padEnd(40)}${"Claude, Codex".padEnd(15)}mixed`);
    expect(text(row({ providers: ["claude-code", "codex"], sources: ["own"] }), 76)).toMatch(/own$/);
    expect(text(row({ agents: [{ provider: "claude-code", sources: ["own", "synced"] }] }), 76)).toMatch(/own, synced$/);
  });

  it("styles the CLIs cell by piece: each label for its provider and the separator plain, nothing else styled", () => {
    const pieces = skillPieces(row({ providers: ["claude-code", "codex"] }), 76);
    expect(pieces.filter((piece) => piece.provider !== undefined)).toEqual([{ text: "Claude", provider: "claude-code" }, { text: "Codex", provider: "codex" }]);
    expect(pieces.find((piece) => piece.text === ", ")).toEqual({ text: ", " });
  });

  it("gives the Skill column up to 40 cells but never less than 16 while the line has them, so the Source cell is what gets cut", () => {
    expect([100, 76, 65, 51, 50, 30, 27, 20, 10, 0].map(skillWidth)).toEqual([40, 38, 27, 16, 16, 13, 10, 3, 0, 0]); // Below 33 cells the name takes what the CLIs column leaves.
    expect(text(row({ name: "n".repeat(60), sources: ["own", "synced", "built-in"], providers: ["claude-code", "codex"] }), 50)).toBe(`${"n".repeat(15)}…  Claude, Codex  own, synced, bui…`);
  });

  it("never draws a line wider than the width, whatever the width", () => {
    for (let width = 0; width <= 90; width += 1) {
      expect(cellWidth(text(row({ name: "x".repeat(40), providers: ["claude-code", "codex"], sources: ["own", "synced", "built-in"] }), width)), String(width)).toBeLessThanOrEqual(width);
      expect(cellWidth(skillsHeaderLine(width)), `header ${String(width)}`).toBeLessThanOrEqual(width);
    }
  });

  it("makes a name printable: a control character is replaced and cannot steer the terminal", () => {
    expect(text(row({ name: "a\u001B[31mb" }), 76)).toContain("a�[31mb");
  });

  it("draws a state line as the coloured label and the fixed text, and a note as plain text", () => {
    expect(skillStatePieces({ kind: "state", provider: "codex", text: "unreadable" }, 76)).toEqual([{ text: "Codex", provider: "codex" }, { text: ": unreadable" }]);
    expect(skillStatePieces({ kind: "note", text: "No skills found." }, 76)).toEqual([{ text: "No skills found." }]);
    expect(piecesText(skillStatePieces({ kind: "note", text: "No skills found." }, 8))).toBe("No skil…");
  });
});
