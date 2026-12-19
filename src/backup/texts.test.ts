import { describe, expect, it } from "vitest";
import { disclaimerLines, disclaimerSentences, listLines, scanNotes } from "./texts.js";
import type { BackupScan } from "./scan.js";

const held = (...labels: string[]) => labels.map((label) => ({ label, files: 1, bytes: 10, skipped: 0 }));
const scan = (overrides: Partial<BackupScan> = {}): BackupScan => ({ projects: [], noFolder: 0, notRestorable: [], restorable: ["Claude Code"], ...overrides });

describe("the disclaimer", () => {
  it.each([
    [["Codex"], "The backup also holds files of Codex."],
    [["Codex", "Jarbas"], "The backup also holds files of Codex and Jarbas."],
    [["Codex", "OpenCode", "Jarbas"], "The backup also holds files of Codex, OpenCode and Jarbas."],
  ])("names %j with commas and an `and` before the last", (names, first) => {
    expect(disclaimerSentences(names, ["Claude Code"])).toEqual([first, "Only Claude Code sessions can be restored for now."]);
    expect(disclaimerLines(names, ["Claude Code"])).toEqual([`${first} Only Claude Code sessions can be restored for now.`]);
  });

  it("names every restorable store the same way, and says only what is held when none can be restored", () => {
    expect(disclaimerSentences(["Codex"], ["Claude Code", "OpenCode"])[1]).toBe("Only Claude Code and OpenCode sessions can be restored for now.");
    expect(disclaimerSentences(["Codex"], [])).toEqual(["The backup also holds files of Codex."]);
  });

  it("is no line when no store with files lacks restore rules", () => {
    expect(disclaimerSentences([], ["Claude Code"])).toEqual([]);
    expect(disclaimerLines([], ["Claude Code"])).toEqual([]);
  });

  it("skips the stores with no files, and is one line in `backup list` and two sentences in the Restore area", () => {
    const given = scan({ notRestorable: [...held("Codex"), { label: "OpenCode", files: 0, bytes: 0, skipped: 0 }] });
    expect(listLines(given, (folder) => folder)).toEqual(["No project in this backup can be restored.", "The backup also holds files of Codex. Only Claude Code sessions can be restored for now."]);
    expect(scanNotes(given)).toEqual(["No project in this backup can be restored.", "The backup also holds files of Codex.", "Only Claude Code sessions can be restored for now."]);
    expect(scanNotes(scan({ notRestorable: [{ label: "OpenCode", files: 0, bytes: 0, skipped: 0 }] }))).toEqual(["No project in this backup can be restored."]);
  });
});
