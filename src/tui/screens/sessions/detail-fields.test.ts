import { describe, expect, it } from "vitest";
import { entry } from "../../../../test/tui-fixtures.js";
import { detailFields, detailLines, folderText, homeRelative } from "./detail-fields.js";
import type { DetailFields, DetailPiece } from "./detail-fields.js";
import { cellWidth } from "../../../text.js";

const join = (pieces: DetailPiece[]): string => pieces.map((piece) => piece.text).join("");

describe("homeRelative", () => {
  it("shortens the home folder and paths inside it to ~", () => {
    expect(homeRelative("/Users/chris", "/Users/chris")).toBe("~");
    expect(homeRelative("/Users/chris/project/app", "/Users/chris")).toBe("~/project/app");
    expect(homeRelative("/Users/chris/project/app", "/Users/chris/")).toBe("~/project/app");
  });

  it("leaves a sibling that only starts with the same letters, and paths outside home", () => {
    expect(homeRelative("/Users/chrisX/app", "/Users/chris")).toBe("/Users/chrisX/app");
    expect(homeRelative("/work/app", "/Users/chris")).toBe("/work/app");
  });

  it("changes nothing for an empty, relative, or root home", () => {
    expect(homeRelative("/work/app", "")).toBe("/work/app");
    expect(homeRelative("/work/app", "work")).toBe("/work/app");
    expect(homeRelative("/work/app", "/")).toBe("/work/app");
  });
});

describe("folderText", () => {
  it("shows the whole folder when it fits, with no branch", () => {
    expect(folderText("~/project/jarbas", 40)).toBe("~/project/jarbas");
  });

  it("cuts the folder from its start, keeping the last folder names", () => {
    expect(folderText("~/project/chriteixeira/jarbas", 20)).toBe("…chriteixeira/jarbas");
  });

  it("never goes over the width", () => {
    for (let width = 0; width <= 60; width += 1) {
      for (const folder of ["~/project/chriteixeira/jarbas", "/work/日本語/プロジェクト", "~"]) {
        expect(cellWidth(folderText(folder, width))).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe("detailFields", () => {
  it("shows every field of a Claude Code session", () => {
    const fields = detailFields(entry({
      title: "TUI layout", projectPath: "/home/me/project/jarbas",
      native: { createdAt: "2026-11-20T10:12:00.000Z", updatedAt: "2026-11-23T18:45:00.000Z", gitBranch: "main", sizeBytes: 1468006 },
    }), "/home/me", "UTC");
    expect(fields).toEqual({
      title: "TUI layout", folder: "~/project/jarbas", branch: "main", created: "20/11/26 10:12", updated: "23/11/26 18:45", size: "1.4 MB", agent: "Claude", provider: "claude-code",
    });
  });

  it("shows the stored branch, `detached` for HEAD, and a dash when there is none, for Claude Code", () => {
    const branch = (gitBranch?: string) => detailFields(entry({ native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch } }), "/home/me", "UTC").branch;
    expect(branch("feature/x")).toBe("feature/x");
    expect(branch("HEAD")).toBe("detached");
    expect(branch("head")).toBe("head");
    expect(branch("HEAD~1")).toBe("HEAD~1");
    expect(branch(undefined)).toBe("-");
    expect(branch("")).toBe("-");
  });

  it("has no branch field for Codex, even when one is stored", () => {
    const fields = detailFields(entry({ provider: "codex", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "main" } }), "/home/me", "UTC");
    expect(fields.branch).toBeUndefined();
  });

  it("uses dashes for what is unknown and the catalog time when there is no native time", () => {
    const fields = detailFields(entry({ provider: "codex", projectPath: "/work/api", native: undefined, updatedAt: "2026-11-18T12:00:00.000Z" }), "/home/me", "UTC");
    expect(fields).toEqual({ title: "Untitled", folder: "/work/api", branch: undefined, created: "-", updated: "18/11/26 12:00", size: "-", agent: "Codex", provider: "codex" });
  });

  it("uses a dash for an unparseable date", () => {
    expect(detailFields(entry({ native: { updatedAt: "garbage", createdAt: "garbage" } }), "/home/me", "UTC")).toMatchObject({ created: "-", updated: "-" });
  });

  it("makes provider text printable", () => {
    const fields = detailFields(entry({ title: "a\u001b[31mb", projectPath: "/work/x\u0007y", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "b\u009bc" } }), "/home/me", "UTC");
    expect(fields).toMatchObject({ title: "a�[31mb", folder: "/work/x�y", branch: "b�c" });
  });
});

describe("detailLines", () => {
  const fields: DetailFields = {
    title: "TUI layout", folder: "~/project/chriteixeira/jarbas", branch: "main", created: "20/11/26 10:12", updated: "23/11/26 18:45", size: "1.4 MB", agent: "Claude", provider: "claude-code",
  };

  it("lays out four lines with labels and values, Branch last on the fourth for Claude Code", () => {
    expect(detailLines(fields, 80).map(join)).toEqual([
      "Title    TUI layout",
      "Folder   ~/project/chriteixeira/jarbas",
      "Created  20/11/26 10:12   Updated 23/11/26 18:45",
      "Size     1.4 MB           Agent   Claude         Branch  main",
    ]);
  });

  it("shows no Branch label and no value for Codex, and still has four lines", () => {
    const lines = detailLines({ ...fields, agent: "Codex", provider: "codex", branch: undefined }, 80).map(join);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe("Size     1.4 MB           Agent   Codex");
    expect(lines.join("\n")).not.toContain("Branch");
  });

  it("shows detached and a dash as they are", () => {
    expect(join(detailLines({ ...fields, branch: "detached" }, 80)[3] ?? [])).toBe("Size     1.4 MB           Agent   Claude         Branch  detached");
    expect(join(detailLines({ ...fields, branch: "-" }, 80)[3] ?? [])).toBe("Size     1.4 MB           Agent   Claude         Branch  -");
  });

  it("cuts a long branch to the line and never wraps it", () => {
    const line = join(detailLines({ ...fields, branch: "feature/a-very-long-branch-name-indeed-and-more" }, 70)[3] ?? []);
    expect(line).toBe("Size     1.4 MB           Agent   Claude         Branch  feature/a-ve…");
    expect(cellWidth(line)).toBe(70);
  });

  it("drops Branch first, then Updated and Agent, as the box narrows", () => {
    const last = (width: number): string => join(detailLines(fields, width)[3] ?? []);
    const dated = (width: number): string => join(detailLines(fields, width)[2] ?? []);
    // Branch needs 57 cells and at least 4 for its value (the whole value when shorter).
    expect(last(61)).toBe("Size     1.4 MB           Agent   Claude         Branch  main");
    expect(last(60)).toBe("Size     1.4 MB           Agent   Claude");
    expect(dated(60)).toContain("Updated");
    expect(last(48)).toBe("Size     1.4 MB           Agent   Claude");
    expect(last(47)).toBe("Size     1.4 MB");
    expect(dated(47)).toBe("Created  20/11/26 10:12");
    expect(detailLines({ ...fields, branch: "-" }, 58).map(join)[3]).toBe("Size     1.4 MB           Agent   Claude         Branch  -");
    expect(detailLines({ ...fields, branch: "-" }, 57).map(join)[3]).toBe("Size     1.4 MB           Agent   Claude");
  });

  it.each([["claude-code", "Claude", "#D97757"], ["codex", "Codex", "#10A37F"], ["opencode", "OpenCode", "#8A8A8A"]] as const)("gives the Agent value of %s its colour, and nothing else a colour", (provider, agent, tint) => {
    for (const width of [80, 48]) {
      const pieces = detailLines({ ...fields, provider, agent, branch: undefined }, width).flat();
      expect(pieces.filter((piece) => piece.tint !== undefined)).toEqual([{ text: agent, label: false, tint }]);
    }
  });

  it("colours the Agent value with the same text the line shows, padded when Branch follows", () => {
    const piece = detailLines(fields, 80)[3]?.find((candidate) => candidate.tint !== undefined);
    expect(piece).toEqual({ text: "Claude".padEnd(15), label: false, tint: "#D97757" });
  });

  it("has no Agent piece, so no colour, when the Agent does not fit", () => {
    expect(detailLines(fields, 47).flat().some((piece) => piece.tint !== undefined)).toBe(false);
  });

  it("marks the labels so the screen can dim them", () => {
    expect(detailLines(fields, 48)[2]?.map((piece) => piece.label)).toEqual([true, false, true, false]);
    expect(detailLines(fields, 80)[3]?.map((piece) => piece.label)).toEqual([true, false, true, false, true, false]);
  });

  it("cuts the title and the folder to one line", () => {
    const lines = detailLines({ ...fields, title: "t".repeat(100) }, 30).map(join);
    expect(lines[0]).toBe(`Title    ${"t".repeat(20)}…`);
    expect(lines[1]).toBe("Folder   …/chriteixeira/jarbas");
    expect(cellWidth(lines[0] ?? "")).toBe(30);
    expect(cellWidth(lines[1] ?? "")).toBe(30);
  });

  it("shows Created and Size alone when Updated and Agent do not fit beside them", () => {
    expect(detailLines(fields, 47).map(join).slice(2)).toEqual(["Created  20/11/26 10:12", "Size     1.4 MB"]);
    expect(detailLines(fields, 48).map(join)[2]).toContain("Updated");
  });

  it("keeps every line within the width, down to nothing", () => {
    for (let width = 0; width <= 80; width += 1) {
      for (const line of detailLines(fields, width)) expect(cellWidth(join(line))).toBeLessThanOrEqual(Math.max(width, 9));
    }
  });
});
