import { describe, expect, it } from "vitest";
import { agentPiece, cutPieces, nameColumnWidth, piecesText, plain, statePieces, tableLine, trimEnd } from "./pieces.js";

describe("nameColumnWidth", () => {
  it("gives the name up to `max` cells, what the last column leaves, and never less than 16 while the line has them", () => {
    // fixed 7, last 24, max 40: room is the width minus 7 and two gaps of 2.
    expect([76, 65, 60, 51, 50, 30, 27, 20, 10, 0].map((width) => nameColumnWidth(width, 7, 24, 40))).toEqual([40, 30, 25, 16, 16, 16, 16, 9, 0, 0]);
    expect(nameColumnWidth(100, 13, 21, 40)).toBe(40);
  });
});

describe("cutPieces and trimEnd", () => {
  it("cuts to the width with an ellipsis, the cut piece keeping its style, and returns a line that already fits whole", () => {
    const pieces = [{ text: "Claude", provider: "claude-code" as const }, plain(", "), { text: "Codex", provider: "codex" as const }];
    expect(cutPieces(pieces, 20)).toEqual(pieces);
    expect(cutPieces(pieces, 9)).toEqual([pieces[0], plain(", "), plain("…")]);
    expect(cutPieces([{ text: "abcdef", dim: true }], 4)).toEqual([{ text: "abc", dim: true }, plain("…")]);
    expect(cutPieces(pieces, 0)).toEqual([]);
  });

  it("drops the spaces at the end and the pieces that were only spaces, and keeps the style of the last piece", () => {
    expect(trimEnd([plain("a "), { text: "b  ", dim: true }, plain("   ")])).toEqual([plain("a "), { text: "b", dim: true }]);
    expect(trimEnd([plain("  ")])).toEqual([]);
  });
});

describe("tableLine", () => {
  it("is the name cut to its column, a gap, the middle, a gap, and the last cells, with no padding at the end and never wider than the width", () => {
    expect(piecesText(tableLine("files", 8, [plain("stdio  ")], [plain("Codex")], 40))).toBe("files     stdio    Codex");
    expect(piecesText(tableLine("files", 8, [plain("stdio")], [plain("  ")], 40))).toBe("files     stdio");
    expect(piecesText(tableLine("files", 8, [plain("stdio")], [plain("Claude, Codex")], 20))).toBe("files     stdio  Cl…");
  });
});

describe("statePieces", () => {
  it("draws a state line as the coloured label and the fixed text, and a note as plain text", () => {
    expect(statePieces({ kind: "state", provider: "codex", text: "no config file" }, 76)).toEqual([{ text: "Codex", provider: "codex" }, { text: ": no config file" }]);
    expect(statePieces({ kind: "note", text: "+3 more" }, 76)).toEqual([{ text: "+3 more" }]);
    expect(agentPiece("claude-code")).toEqual({ text: "Claude", provider: "claude-code" });
  });

  it("cuts to the width with an ellipsis, and makes every text printable", () => {
    expect(piecesText(statePieces({ kind: "note", text: "No skills found." }, 8))).toBe("No skil…");
    expect(piecesText(statePieces({ kind: "note", text: "a\u001B[31mb" }, 76))).not.toContain("\u001B");
    expect(piecesText(statePieces({ kind: "state", provider: "codex", text: "a\u001B[31mb" }, 76))).not.toContain("\u001B");
  });
});
