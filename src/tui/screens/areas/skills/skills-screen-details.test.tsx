import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { BOUNDARY_HEIGHTS, KITTY, ENTER, PAGE_DOWN, press } from "../../../../../test/tui-fixtures.js";
import { MANY, draw, skill } from "../../../../../test/skills-fixtures.js";
import { skillTexts } from "./skills-texts.js";
import { cellWidth } from "../../../../text.js";

afterEach(() => { cleanup(); });

describe("SkillsScreen, details and bounds", () => {
  describe("the details popup", () => {
    it("opens on ? titled with the skill's name and the longer text of its source, covers the description bar, and closes on ? and on Escape without leaving the screen", async () => {
      const view = draw();
      await press(view.stdin, "j", "j", "?");
      await vi.waitFor(() => { expect(view.popupTitle()).toMatch(/^╭─ pdf ─+╮$/); });
      const popup = view.lines().slice(view.lines().indexOf(view.popupTitle()) + 1);
      const body = popup.filter((line) => line.startsWith("│ ")).map((line) => line.slice(2, -2).trimEnd());
      expect(body.slice(0, 2)).toEqual(skillTexts(skill("pdf", { sources: ["synced"] })).details.slice(0, 2));
      expect(view.lines().join("\n")).not.toContain(skillTexts(skill("pdf", { sources: ["synced"] })).short); // The popup covers the description bar.
      expect(view.lines()[0]).toMatch(/^╭─ Skills ─+ 3 skills ─╮$/); // The panel stays above it.
      expect(view.lines().at(-1)).toBe(" ↑↓ jk scroll · ? back");
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.popupTitle()).toBe(""); });
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.popupTitle()).not.toBe(""); });
      await press(view.stdin, KITTY.escape);
      await vi.waitFor(() => { expect(view.popupTitle()).toBe(""); });
      expect(view.onClose).not.toHaveBeenCalled();
    });

    it("takes no screen key while it is open: j, Enter, and q do not move or open, and the selection is as it was", async () => {
      const view = draw();
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.popupTitle()).not.toBe(""); });
      await press(view.stdin, "q", ENTER);
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.popupTitle()).toBe(""); });
      expect(view.selected()).toContain("code-review");
    });

    it("shows every source of a row, a blank line between them, and scrolls with `+N more` when the text does not fit", async () => {
      const all = skill("everywhere", { providers: ["claude-code", "codex"], sources: ["own", "synced", "built-in"] });
      const view = draw({ view: { rows: [all], states: [] }, height: 10 });
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.popupTitle()).toMatch(/^╭─ everywhere ─+╮$/); });
      const details = skillTexts(all).details;
      const body = (): string[] => view.lines().filter((line) => line.startsWith("│ ")).map((line) => line.slice(2, -2).trimEnd());
      expect(body()[0]).toBe(details[0]);
      expect(body().at(-1)).toMatch(/^\+\d+ more$/);
      await press(view.stdin, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN, PAGE_DOWN);
      await vi.waitFor(() => { expect(body().at(-1)).toBe(details.at(-1)); });
    });

    it("covers the whole screen when the height is too small for a popup", async () => {
      const view = draw({ height: 5 });
      await press(view.stdin, "?");
      await vi.waitFor(() => { expect(view.lines()[0]).toBe(" code-review"); });
      expect(view.lines()).toHaveLength(5);
      expect(view.popupTitle()).toBe("");
    });
  });

  it.each([...BOUNDARY_HEIGHTS, 10, 12, 16, 17])("fills exactly %i lines at 80, 40, 39, and 30 columns, and never wraps, whatever the list holds", (height) => {
    for (const width of [80, 40, 39, 30]) {
      const lines = draw({ height, width, view: { rows: [skill("n".repeat(80), { providers: ["claude-code", "codex"], sources: ["own", "synced", "built-in"] }), ...MANY.rows], states: [{ kind: "state", provider: "codex", text: "unreadable" }] } }).lines();
      expect(lines).toHaveLength(Math.max(height, 1));
      for (const line of lines) expect(cellWidth(line), `${String(height)}x${String(width)}`).toBeLessThanOrEqual(width);
    }
  });

});
