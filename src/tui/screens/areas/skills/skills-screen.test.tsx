import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ALT_Q, ARROW_DOWN, ARROW_UP, CTRL_Q, ENTER, ESCAPE, KITTY, press } from "../../../../../test/tui-fixtures.js";
import { FEW, MANY, draw, skill } from "../../../../../test/skills-fixtures.js";
import { SkillsScreen } from "./skills-screen.js";

afterEach(() => { cleanup(); });

describe("SkillsScreen", () => {
  it("draws, at 80 by 24, the title, the column header, one row per skill with the selection marked, the description bar of the selected row, and the hints", () => {
    expect(draw().lines()).toEqual([
      " Skills",
      "",
      "   Skill                                   CLIs           Source",
      " > code-review                             Claude, Codex  own",
      "   imagegen                                Codex          built-in",
      "   pdf                                     Claude         synced",
      "", "", "", "", "", "", "", "", "", "", "", "", "", "",
      " ──────────────────────────────────────────────────────────────────────────────",
      " A skill in your own skills folder for this CLI, not synced and not built in.",
      " ──────────────────────────────────────────────────────────────────────────────",
      " ↑↓ jk move · ? details · esc home · q quit",
    ]);
  });

  it("draws the fixed state lines under the rows, and a note alone with no column header and no selectable row", () => {
    const states = draw({ view: { rows: FEW.rows, states: [{ kind: "state", provider: "claude-code", text: "CLI not checked in Settings" }, { kind: "state", provider: "codex", text: "unreadable" }] } }).lines();
    expect(states.slice(5, 8)).toEqual(["   pdf                                     Claude         synced", " Claude: CLI not checked in Settings", " Codex: unreadable"]);
    const note = draw({ view: { rows: [], states: [{ kind: "note", text: "Skills: not checked. Check a CLI and Read skills in Settings." }] } }).lines();
    expect(note.slice(0, 3)).toEqual([" Skills", "", " Skills: not checked. Check a CLI and Read skills in Settings."]);
    expect(note.join("\n")).not.toContain("Skill  ");
    expect(note.join("\n")).not.toContain("─────"); // Nothing is selected, so there is no description to show.
    expect(note.at(-1)).toBe(" esc home · q quit"); // And no `?` to press.
  });

  it("follows the selection with the description bar: the line of the selected row's source, and one fixed sentence for a row with several", async () => {
    const view = draw({ view: { rows: [...FEW.rows, skill("both", { providers: ["claude-code", "codex"], sources: ["own", "synced"] })], states: [] } });
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("pdf"); });
    expect(view.lines().at(-3)).toBe(" A skill that claude.ai syncs into Claude Code.");
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(view.selected()).toContain("both"); });
    expect(view.lines().at(-3)).toBe(" Found as own, synced. Press ? for what each one means.");
  });

  describe("moving and scrolling", () => {
    it("moves on the arrows, j and k, clamps at both ends, and scrolls a window that follows the selection and never leaves room at the bottom", async () => {
      const view = draw({ view: MANY, height: 9 }); // Hints, header, title: three rows.
      const rows = (): string[] => view.lines().filter((line) => /skill-\d\d/.test(line));
      expect(rows().map((line) => line.slice(0, 15))).toEqual([" > skill-00    ", "   skill-01    ", "   skill-02    "]);
      await press(view.stdin, "j", ARROW_DOWN, "j");
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-03"); });
      expect(rows().map((line) => line.slice(3, 11))).toEqual(["skill-01", "skill-02", "skill-03"]);
      for (let index = 0; index < 20; index += 1) view.stdin.write("j");
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-14"); });
      expect(rows().map((line) => line.slice(3, 11))).toEqual(["skill-12", "skill-13", "skill-14"]);
      await press(view.stdin, "k", ARROW_UP);
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-12"); });
      expect(rows().map((line) => line.slice(3, 11))).toEqual(["skill-12", "skill-13", "skill-14"]); // The window stays until the selection leaves it.
      for (let index = 0; index < 20; index += 1) view.stdin.write("k");
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-00"); });
      expect(rows().map((line) => line.slice(3, 11))).toEqual(["skill-00", "skill-01", "skill-02"]);
    });

    it("counts moves written in the same tick as moves, so Down twice and Up once from the second row end on the third", async () => {
      const view = draw({ view: MANY });
      await press(view.stdin, "j");
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-01"); }); // The screen takes keys.
      for (const key of ["j", "j", "k"]) view.stdin.write(key);
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-02"); });
    });

    it("keeps the selection on a row that is still there when the list is shorter than the selection, and moves from there", async () => {
      const view = draw({ view: MANY });
      await press(view.stdin, "j", "j", "j", "j", "j");
      await vi.waitFor(() => { expect(view.selected()).toContain("skill-05"); });
      view.rerender(<SkillsScreen view={FEW} height={24} width={80} onClose={view.onClose} onQuit={view.onQuit} />);
      await vi.waitFor(() => { expect(view.selected()).toContain("pdf"); });
      await press(view.stdin, "k");
      await vi.waitFor(() => { expect(view.selected()).toContain("imagegen"); });
    });
  });

  it("at height 1 keeps only the key hints", () => {
    expect(draw({ height: 1 }).lines()).toEqual([" ↑↓ jk move · ? details · esc home · q quit"]);
  });

  describe("keys", () => {
    it.each([["Escape", ESCAPE], ["Escape in the kitty form", KITTY.escape]])("go back to Home on %s", async (_name, key) => {
      const view = draw();
      await press(view.stdin, key);
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
    });

    it("quit on q", async () => {
      const view = draw();
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onClose).not.toHaveBeenCalled();
    });

    it.each([["Enter", ENTER], ["space", " "], ["r", "r"], ["a digit", "1"], ["a paste of qq", "qq"], ["Ctrl+Q", CTRL_Q], ["Alt+Q", ALT_Q]])("ignore %s", async (_name, key) => {
      const view = draw();
      // Escape after it is the positive marker: its close is the proof that the key before it was handled, and did nothing.
      await press(view.stdin, key, ESCAPE);
      await vi.waitFor(() => { expect(view.onClose).toHaveBeenCalledOnce(); });
      expect(view.onQuit).not.toHaveBeenCalled();
      expect(view.selected()).toContain("code-review");
    });

    it("ignore every key while the shell has taken them in the same tick (blocked)", async () => {
      let taken = true;
      const view = draw({ blocked: () => taken });
      await press(view.stdin, ESCAPE, "q", "j", "?");
      taken = false;
      await press(view.stdin, "q");
      await vi.waitFor(() => { expect(view.onQuit).toHaveBeenCalledOnce(); });
      expect(view.onClose).not.toHaveBeenCalled();
      expect(view.selected()).toContain("code-review");
      expect(view.popupTitle()).toBe("");
    });

    it("read a ? and the Escape right behind it in the same tick in order: the Escape closes the details, and the key after it is the screen's", async () => {
      const view = draw();
      await press(view.stdin, "j");
      await vi.waitFor(() => { expect(view.selected()).toContain("imagegen"); }); // The screen takes keys.
      for (const key of ["?", KITTY.escape, "j"]) view.stdin.write(key);
      // Only the screen with its details closed can move the selection down: with the details open `j` scrolls them, and had the Escape left the screen the close would be called.
      await vi.waitFor(() => { expect(view.selected()).toContain("pdf"); });
      expect(view.onClose).not.toHaveBeenCalled();
      expect(view.popupTitle()).toBe("");
    });
  });
});
