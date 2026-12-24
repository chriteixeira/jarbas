import { describe, expect, it } from "vitest";
import { createText, createdLines, createdSentences, disclaimerLines, disclaimerSentences, listLines, scanStatus } from "./texts.js";
import type { BackupSummary } from "./create.js";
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

  it("skips the stores with no files, and is one line in `backup list`", () => {
    const given = scan({ notRestorable: [...held("Codex"), { label: "OpenCode", files: 0, bytes: 0, skipped: 0 }] });
    expect(listLines(given, (folder) => folder)).toEqual(["No project in this backup can be restored.", "The backup also holds files of Codex. Only Claude Code sessions can be restored for now."]);
  });
});

describe("a new backup's lines, shared by `backup create` and the Create page", () => {
  const store = (label: string, files: number) => ({ label, files, bytes: files * 1000, skipped: 0 });
  const summary = (codex: number, jarbas: number): BackupSummary => ({ sources: [store("Claude Code", 2), store("Codex", codex), store("OpenCode", 0), store("Jarbas", jarbas)], archiveBytes: 1500 });

  it("names the stores with files that cannot be restored, and every one that can, matched by label", () => {
    expect(createdSentences(summary(3, 1), ["Claude Code"])).toEqual(["The backup also holds files of Codex and Jarbas.", "Only Claude Code sessions can be restored for now."]);
    expect(createdSentences(summary(0, 0), ["Claude Code"])).toEqual([]);
    expect(createdSentences(summary(3, 0), [])).toEqual(["The backup also holds files of Claude Code and Codex."]);
  });

  it("prints a line per store, the written line with the name given, and the disclaimer as one line, or none", () => {
    expect(createdLines(summary(3, 0), "b.jbk", ["Claude Code"])).toEqual([
      "Claude Code: 2 files, 2.0 KB", "Codex: 3 files, 3.0 KB", "OpenCode: no files", "Jarbas: no files", "Backup written: 1.5 KB, b.jbk",
      "The backup also holds files of Codex. Only Claude Code sessions can be restored for now.",
    ]);
    expect(createdLines(summary(0, 0), "b.jbk", ["Claude Code"]).at(-1)).toBe("Backup written: 1.5 KB, b.jbk");
  });

  it("gives a refusal or failure its fixed text, with the system code where the text has a place for one", () => {
    expect(createText({ code: "exists" })).toBe("The backup file already exists. Choose another name.");
    expect(createText({ code: "write-failed", errno: "ENOSPC" })).toBe("Could not write the backup file (ENOSPC). No backup was written.");
    expect(createText({ code: "read-failed" })).toBe("Could not read a session file. No backup was written.");
  });
});

describe("the Restore area's status line", () => {
  it("says what can be restored, then the other stores with files, then the projects with no readable folder, in one line", () => {
    const given = scan({ noFolder: 2, notRestorable: [...held("Codex", "OpenCode", "Jarbas"), { label: "Empty", files: 0, bytes: 0, skipped: 0 }] });
    expect(scanStatus(given)).toBe("Only Claude Code can be restored now. Also backed up: Codex, OpenCode, Jarbas. 2 projects with no readable folder.");
    expect(scanStatus(scan({ noFolder: 1 }))).toBe("1 project with no readable folder.");
    expect(scanStatus(scan({ notRestorable: held("Codex"), restorable: [] }))).toBe("Backed up, not restorable yet: Codex.");
    expect(scanStatus(scan({ notRestorable: held("Codex"), restorable: ["Claude Code", "OpenCode"] }))).toBe("Only Claude Code and OpenCode can be restored now. Also backed up: Codex.");
    expect(scanStatus(scan())).toBe("");
  });

  it("keeps what can be restored and the stores whole at 80 columns, with three stores named: only the count is cut", () => {
    const given = scan({ noFolder: 99999, notRestorable: held("Codex", "OpenCode", "Jarbas") });
    const stores = scanStatus({ ...given, noFolder: 0 });
    expect(stores.length).toBeLessThanOrEqual(78);
    expect(scanStatus(given).startsWith(stores)).toBe(true);
  });
});
