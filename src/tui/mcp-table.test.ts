import { describe, expect, it } from "vitest";
import type { McpLine } from "../inventory/mcp-view.js";
import { mcpHeaderLine, mcpPieces, piecesText, serverWidth } from "./mcp-table.js";
import type { Piece } from "./mcp-table.js";
import { cellWidth } from "../text.js";

type ServerLine = Extract<McpLine, { kind: "server" }>;
const server = (overrides: Partial<ServerLine> = {}): ServerLine => ({
  kind: "server", name: "files", type: "stdio", agents: [{ provider: "claude-code", disabled: false }], ...overrides,
});
const both = (disabled = false): ServerLine["agents"] => [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled }];
const text = (item: McpLine, width: number): string => piecesText(mcpPieces(item, width));

describe("MCP table", () => {
  it("draws the header and a server line in aligned columns at 76 cells: Server, Type, Agents", () => {
    expect(mcpHeaderLine(76)).toBe(`${"Server".padEnd(42)}${"Type".padEnd(9)}Agents`);
    expect(text(server({ agents: both() }), 76)).toBe(`${"files".padEnd(42)}${"stdio".padEnd(9)}Claude, Codex`);
    expect(text(server({ name: "docs", type: "mixed", agents: [{ provider: "codex", disabled: true }] }), 76)).toBe(`${"docs".padEnd(42)}${"mixed".padEnd(9)}Codex (disabled)`);
  });

  it("styles the Agents cell by piece: each label for its provider, the separator plain, the suffix dim, and nothing else styled", () => {
    expect(mcpPieces(server({ agents: both(true) }), 76).filter((piece) => piece.provider !== undefined || piece.dim === true)).toEqual([
      { text: "Claude", provider: "claude-code" }, { text: "Codex", provider: "codex" }, { text: " (disabled)", dim: true },
    ]);
    expect(mcpPieces(server({ agents: both() }), 76).find((piece) => piece.text === ", ")).toEqual({ text: ", " });
  });

  it("draws a state line as the coloured label and the fixed text, and a note as plain text", () => {
    const pieces = mcpPieces({ kind: "state", provider: "codex", text: "no config file" }, 76);
    expect(pieces).toEqual([{ text: "Codex", provider: "codex" }, { text: ": no config file" }]);
    expect(mcpPieces({ kind: "note", text: "+3 more" }, 76)).toEqual([{ text: "+3 more" }]);
  });

  it("gives the Server column up to 40 cells but never less than 16 while the line has them, so the Agents cell is what gets cut", () => {
    expect([76, 65, 60, 51, 50, 30, 27, 20, 10, 0].map(serverWidth)).toEqual([40, 30, 25, 16, 16, 16, 16, 9, 0, 0]);
  });

  it("at 50 cells keeps a 16 cell name and cuts the Agents cell with an ellipsis, its colours kept", () => {
    const pieces = mcpPieces(server({ name: "n".repeat(30), agents: both(true) }), 50);
    expect(piecesText(pieces)).toBe(`${"n".repeat(15)}…  stdio    Claude, Codex (disable…`);
    expect(pieces.find((piece) => piece.provider === "codex")).toEqual({ text: "Codex", provider: "codex" });
    expect(pieces.some((piece) => piece.text === "…" && piece.provider === undefined)).toBe(true);
  });

  it("cuts a long name with an ellipsis in its column", () => {
    expect(text(server({ name: "n".repeat(60) }), 76).startsWith(`${"n".repeat(39)}…  stdio`)).toBe(true);
  });

  it("makes every text printable", () => {
    expect(text(server({ name: "a\u001B[31mb" }), 76)).not.toContain("\u001B");
    expect(text({ kind: "note", text: "a\u001B[31mb" }, 76)).not.toContain("\u001B");
    expect(text({ kind: "state", provider: "codex", text: "a\u001B[31mb" }, 76)).not.toContain("\u001B");
  });

  it.each([0, 1, 5, 11, 20, 29, 40, 50, 60, 76, 100])("never takes more than %i cells, so a line never wraps", (width) => {
    const items: McpLine[] = [server({ name: "n".repeat(80), type: "unknown", agents: both(true) }), { kind: "state", provider: "opencode", text: "no config file" }, { kind: "note", text: "x".repeat(120) }];
    expect(cellWidth(mcpHeaderLine(width))).toBeLessThanOrEqual(width);
    for (const item of items) expect(cellWidth(text(item, width)), item.kind).toBeLessThanOrEqual(width);
  });

  it("has no piece with empty text and no trailing space on a line", () => {
    const pieces: Piece[] = [...mcpPieces(server({ agents: both() }), 40), ...mcpPieces(server(), 12)];
    expect(pieces.every((piece) => piece.text !== "")).toBe(true);
    expect(text(server(), 76)).toBe(text(server(), 76).trimEnd());
  });
});
