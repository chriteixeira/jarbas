import { afterEach, describe, expect, it } from "vitest";
import { Box } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { DetailsItem } from "./description.js";
import { ScreenFooter } from "./screen-footer.js";
import { spinning } from "../../../test/tui-fixtures.js";

afterEach(() => { cleanup(); });

const ITEM: DetailsItem = { label: "Codex", texts: { short: "Lists Codex sessions.", details: ["First line.", "Second line.", "Third line.", "Fourth line."] } };
const HINTS = [{ keys: "j", label: "down" }, { keys: "q", label: "quit" }];
const POPUP = { mode: "popup", rows: 5, textRows: 3 } as const;

function draw(props: Partial<Parameters<typeof ScreenFooter>[0]> = {}): string[] {
  const view = render(
    <Box flexDirection="column" width={40}>
      <ScreenFooter details={{ geometry: undefined, scroll: 0 }} item={ITEM} width={40} bar hints items={HINTS} {...props} />
    </Box>,
  );
  return (view.lastFrame() ?? "").split("\n");
}

describe("ScreenFooter", () => {
  it("draws the description bar and the screen's hints while the popup is closed", () => {
    expect(draw()).toEqual([" Lists Codex sessions.", " j down · q quit"]);
  });

  it("draws the popup in the bar's place while it is open (the layout then gives no bar), with the popup's own hints", () => {
    expect(draw({ details: { geometry: POPUP, scroll: 0 }, bar: false })).toEqual([
      `╭─ Codex ${"─".repeat(30)}╮`,
      `│ First line.${" ".repeat(26)}│`,
      `│ Second line.${" ".repeat(25)}│`,
      `│ +2 more${" ".repeat(30)}│`,
      `╰${"─".repeat(38)}╯`,
      " ↑↓ jk scroll · ? back",
    ]);
  });

  it("draws no popup for a full-screen geometry or for no item: the screen draws the full view itself", () => {
    expect(draw({ details: { geometry: { mode: "full", rows: 20, textRows: 17 }, scroll: 0 }, bar: false })).toEqual([" j down · q quit"]);
    expect(draw({ item: undefined, details: { geometry: POPUP, scroll: 0 }, bar: false })).toEqual([" j down · q quit"]);
  });

  it("puts the notice in the bar's line, and the bar's line back to the description without one", () => {
    expect(draw({ notice: "Could not save." })).toEqual([" Could not save.", " j down · q quit"]);
  });

  it("puts the notice in the hint row when there is no bar to carry it, so a failure is never silent", () => {
    expect(draw({ bar: false, notice: "Could not save." })).toEqual([" Could not save."]);
  });

  it("hides the notice while the popup is open: the popup's hints keep the row", () => {
    const lines = draw({ bar: false, notice: "Could not save.", details: { geometry: POPUP, scroll: 0 } });
    expect(lines.join("\n")).not.toContain("Could not save.");
    expect(lines.at(-1)).toBe(" ↑↓ jk scroll · ? back");
  });

  it("puts the progress, with the spinner, in the bar's line while the shell waits, and keeps the hints", () => {
    const lines = draw({ progress: "Saving..." });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(spinning("Saving..."));
    expect(lines[1]).toBe(" j down · q quit");
  });

  it("draws no progress where the layout has no bar: the hint line keeps its row", () => {
    expect(draw({ bar: false, progress: "Saving..." })).toEqual([" j down · q quit"]);
  });

  it("draws no hint line when the layout has no room for one", () => {
    expect(draw({ hints: false })).toEqual([" Lists Codex sessions."]);
  });
});
