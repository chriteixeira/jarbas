import { describe, expect, it } from "vitest";
import { entry } from "../../../test/tui-fixtures.js";
import { AGENT_WIDTH, ARCHIVED_MARK, CLAUDE_ORANGE, CODEX_GREEN, HEADER_PARTS, OPENCODE_GREY, PANEL_HEADER_STYLE, RUNNING_MARKS, agentColor, agentLabel, columnWidths, longestProject, rowCells, rowParts, rowStyle, runningColor } from "./row.js";
import { ACCENT_COLOR, DIVIDER_COLOR, RUNNING_ACTIVE_COLOR } from "../components/accent.js";
import type { RunningStatus } from "../../providers/running.js";

const parts = (overrides: Parameters<typeof entry>[0] = {}) => rowParts(entry(overrides), "UTC");

describe("agentLabel", () => {
  it("maps the stored provider names to the labels the screen shows", () => {
    expect(agentLabel("claude-code")).toBe("Claude");
    expect(agentLabel("codex")).toBe("Codex");
    expect(agentLabel("opencode")).toBe("OpenCode");
  });

  it("gives the Agent column the width of the longest label, so OpenCode is not cut", () => {
    expect(AGENT_WIDTH).toBe(8);
    expect(rowCells(parts({ provider: "opencode" }), 80).agent).toBe("OpenCode");
    expect(rowCells(HEADER_PARTS, 80).agent).toHaveLength(AGENT_WIDTH);
  });
});

describe("rowParts", () => {
  it("returns the date, agent, title, folder name without the branch, and the provider", () => {
    expect(parts({ provider: "codex", title: "Fix login", projectPath: "/work/shop", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "main" } })).toEqual({
      provider: "codex", date: "17/11/26 10:00", agent: "Codex", title: "Fix login", project: "shop", archived: false,
    });
  });

  it("falls back to Untitled when there is no title", () => {
    expect(parts()).toMatchObject({ agent: "Claude", title: "Untitled", project: "app" });
  });

  it("prefers the user title over the native title", () => {
    expect(parts({ title: "Mine", native: { updatedAt: "2026-11-17T10:00:00.000Z", title: "Theirs" } }).title).toBe("Mine");
    expect(parts({ native: { updatedAt: "2026-11-17T10:00:00.000Z", title: "Theirs" } }).title).toBe("Theirs");
  });

  it("uses the catalog time when there is no native time", () => {
    expect(parts({ native: undefined, updatedAt: "2025-05-04T03:02:01.000Z" }).date).toBe("04/05/25 03:02");
  });

  it("flags an archived session", () => {
    expect(parts({ archived: true }).archived).toBe(true);
  });

  it("has no terminal controls, even if a title slipped past the catalog schema", () => {
    const row = parts({ title: "evil\u001B]0;owned\u0007\nnext", projectPath: "/work/p‮q", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "b‮r" } });
    for (const text of [row.title, row.project]) expect(text).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
    expect(row.title).toBe("evil�]0;owned��next");
  });
});

describe("rowCells", () => {
  it("pads the date, agent, and title cells and leaves the last cell unpadded", () => {
    const cells = rowCells(parts({ title: "Fix login" }), 80);
    expect(cells).toEqual({ date: "17/11/26 10:00", agent: "Claude  ", title: `Fix login${" ".repeat(11)}`, project: "app" });
  });

  it("pads the Codex label to the same width as the Claude one", () => {
    expect(rowCells(parts({ provider: "codex" }), 80).agent).toBe("Codex   ");
  });

  it("cuts a long title and a long project to their columns", () => {
    const cells = rowCells(parts({ title: "x".repeat(100), projectPath: `/work/${"y".repeat(60)}` }), 80);
    expect(cells.title).toHaveLength(columnWidths(80).title);
    expect(cells.title.endsWith("…")).toBe(true);
    expect(cells.project).toHaveLength(columnWidths(80).project);
    expect(cells.project.endsWith("…")).toBe(true);
  });

  it("keeps the archived mark whole after a cut title", () => {
    const cell = rowCells(parts({ title: "x".repeat(100), archived: true }), 80).title;
    expect(cell).toHaveLength(columnWidths(80).title);
    expect(cell.endsWith(`…${ARCHIVED_MARK}`)).toBe(true);
  });

  it("gives the title the space the folder leaves, and fits in the width", () => {
    for (const width of [0, 10, 26, 40, 80, 200]) {
      for (const longest of [0, 5, 30, 200]) {
        const { title, project } = columnWidths(width, longest);
        expect(title).toBeGreaterThanOrEqual(0);
        expect(project).toBeLessThanOrEqual(40);
        expect(project).toBeLessThanOrEqual(Math.max(longest, 6));
        expect(title + project).toBe(Math.max(0, width - 30));
      }
    }
  });

  it("takes up to 40 percent of the inner width, at most 40 cells, and keeps the title at 20 or more", () => {
    // Inner widths are the terminal widths minus the 4 columns of the box.
    expect(columnWidths(58, 60)).toEqual({ title: 20, project: 8 });
    expect(columnWidths(78, 60)).toEqual({ title: 20, project: 28 });
    expect(columnWidths(96, 60)).toEqual({ title: 28, project: 38 });
    expect(columnWidths(136, 60)).toEqual({ title: 66, project: 40 });
  });

  it("never makes the folder wider than its longest value, and gives the title the rest", () => {
    expect(columnWidths(76, 12)).toEqual({ title: 34, project: 12 });
    expect(columnWidths(136, 10)).toEqual({ title: 96, project: 10 });
    expect(columnWidths(96, 0)).toEqual({ title: 60, project: 6 });
    expect(columnWidths(76).project).toBe(26);
  });

  it("measures the folder name alone, never a branch", () => {
    const row = parts({ projectPath: "/work/jarbas", native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "feature/tui-folder" } });
    expect(row.project).toBe("jarbas");
    expect(longestProject([row])).toBe(6);
    expect(columnWidths(76, longestProject([row])).project).toBe(6);
    expect(columnWidths(136, longestProject([row])).project).toBe(6);
  });

  it("splits a narrow line without letting either column go negative", () => {
    expect(columnWidths(40, 60)).toEqual({ title: 5, project: 5 });
    expect(columnWidths(28, 60)).toEqual({ title: 0, project: 0 });
    expect(columnWidths(10, 60)).toEqual({ title: 0, project: 0 });
  });

  it("finds the longest folder text", () => {
    expect(longestProject([])).toBe(0);
    expect(longestProject([{ project: "app" }, { project: "shop-front" }, { project: "x" }])).toBe(10);
  });

  it("cuts a folder to the column and keeps every row one line", () => {
    const cells = rowCells(parts({ projectPath: `/work/${"y".repeat(60)}`, native: { updatedAt: "2026-11-17T10:00:00.000Z", gitBranch: "feature/long" } }), 76, 60);
    expect(cells.project).toHaveLength(26);
    expect(cells.project.endsWith("…")).toBe(true);
  });

  it("builds the header with the same columns", () => {
    const header = rowCells(HEADER_PARTS, 80);
    expect(header.date).toBe("Date          ");
    expect(header.agent).toBe("Agent   ");
    expect(header.title.trimEnd()).toBe("Title");
    expect(header.project).toBe("Folder");
  });
});

describe("colour", () => {
  it("draws the column header dim", () => {
    expect(PANEL_HEADER_STYLE).toEqual({ dimColor: true });
  });

  it("gives every agent its own colour: Claude orange, Codex green, OpenCode a mid grey", () => {
    expect(agentColor("claude-code")).toBe("#D97757");
    expect(agentColor("codex")).toBe("#10A37F");
    expect(agentColor("opencode")).toBe("#8A8A8A");
    expect(agentColor("claude-code")).toBe(CLAUDE_ORANGE);
    expect(agentColor("codex")).toBe(CODEX_GREEN);
    expect(agentColor("opencode")).toBe(OPENCODE_GREY);
  });

  it("has a colour for every provider, and no two agents share one", () => {
    const providers = ["claude-code", "codex", "opencode"] as const;
    const colours = providers.map((provider) => agentColor(provider));
    for (const colour of colours) expect(colour).toMatch(/^#[0-9A-F]{6}$/);
    expect(new Set(colours).size).toBe(providers.length);
  });

  it("draws an unselected row plain with a dim project, the same for both agents", () => {
    expect(rowStyle(false)).toEqual({ inverse: false, dimProject: true });
  });

  it("draws the selected row inverted with nothing dimmed, the same for both agents", () => {
    expect(rowStyle(true)).toEqual({ inverse: true, dimProject: false });
  });
});

describe("the running marks", () => {
  /** The title cell (and its mark) of a row whose title column is exactly `titleWidth` cells, found by widening the row. */
  function titleOf(titleWidth: number, title: string, archived: boolean, running?: RunningStatus) {
    const width = Array.from({ length: 300 }, (_, index) => index).find((candidate) => columnWidths(candidate, 0).title === titleWidth);
    if (width === undefined) throw new Error(`no row width gives a title of ${String(titleWidth)}`);
    const cells = rowCells(rowParts(entry({ title, archived }), "UTC", running), width, 0);
    expect(cells.title, `title cell at ${String(titleWidth)}`).toHaveLength(titleWidth);
    return cells;
  }

  it("has one word per status, in brackets like the archived mark", () => {
    expect(RUNNING_MARKS).toEqual({ idle: " [idle]", busy: " [busy]", waiting: " [waiting]" });
  });

  it("puts the status in the row's words, and only when there is one", () => {
    expect(rowParts(entry(), "UTC", "busy").running).toBe("busy");
    expect(rowParts(entry(), "UTC")).not.toHaveProperty("running");
  });

  it.each<RunningStatus>(["idle", "busy", "waiting"])("ends the title cell with the whole [%s] mark, after the padded title, and names it for its colour", (status) => {
    const cells = titleOf(30, "Fix login", false, status);
    expect(cells.title).toBe(`Fix login${" ".repeat(30 - 9 - RUNNING_MARKS[status].length)}${RUNNING_MARKS[status]}`);
    expect(cells.mark).toEqual({ text: RUNNING_MARKS[status], status });
  });

  it("has no mark for a session that is not running", () => {
    expect(titleOf(30, "Fix login", false)).not.toHaveProperty("mark");
    expect(titleOf(30, "Fix login", true)).not.toHaveProperty("mark");
  });

  it("keeps the running mark whole after a cut title, as the archived one", () => {
    const cells = titleOf(20, "x".repeat(100), false, "waiting");
    expect(cells.title).toBe(`${"x".repeat(9)}…${RUNNING_MARKS.waiting}`);
    expect(cells.mark?.status).toBe("waiting");
  });

  it("keeps the mark whole down to a title of four cells beside it, and cuts it with the title one cell below", () => {
    const edge = RUNNING_MARKS.busy.length + 4;
    expect(titleOf(edge, "Fix login", false, "busy").title).toBe("Fix… [busy]");
    const cut = titleOf(edge - 1, "Fix login", false, "busy");
    expect(cut.title).toBe("Fix login…");
    expect(cut).not.toHaveProperty("mark"); // A cut mark is plain text: no colour on half a word.
  });

  describe("an archived session that runs", () => {
    it("shows the archived mark, then the running mark, both whole, when the column leaves the title four cells beside them", () => {
      const both = ARCHIVED_MARK.length + RUNNING_MARKS.idle.length;
      expect(titleOf(40, "Fix login", true, "idle").title).toBe(`Fix login${" ".repeat(40 - 9 - both)} [archived] [idle]`);
      expect(titleOf(both + 4, "Fix login", true, "idle").title).toBe("Fix… [archived] [idle]");
    });

    it("keeps the running mark whole and cuts the archived mark with the title when both do not fit: what happens now comes first", () => {
      const both = ARCHIVED_MARK.length + RUNNING_MARKS.idle.length;
      const cells = titleOf(both + 3, "Fix login", true, "idle");
      expect(cells.title).toBe(`Fix login [ar…${RUNNING_MARKS.idle}`);
      expect(cells.mark?.status).toBe("idle");
      expect(titleOf(20, "x".repeat(100), true, "waiting").title).toBe(`${"x".repeat(9)}…${RUNNING_MARKS.waiting}`); // A long title leaves no room for the archived mark at all.
    });

    it("cuts everything as one text when not even the running mark fits whole", () => {
      const cells = titleOf(RUNNING_MARKS.busy.length + 3, "Fix login", true, "busy");
      expect(cells.title).toBe("Fix login…");
      expect(cells).not.toHaveProperty("mark");
    });
  });

  it("colours idle in the Jarbas green, and busy and waiting in the amber, the same value as the divider under its own name", () => {
    expect(runningColor("idle")).toBe(ACCENT_COLOR);
    expect(runningColor("busy")).toBe(RUNNING_ACTIVE_COLOR);
    expect(runningColor("waiting")).toBe(RUNNING_ACTIVE_COLOR);
    expect(RUNNING_ACTIVE_COLOR).toBe(DIVIDER_COLOR);
  });
});
