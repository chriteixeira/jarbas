import { describe, expect, it } from "vitest";
import { PAGE_FEATURES } from "../lib/turn-on.js";
import { CARD_TEXT_MAX, NO_CLI_TEXT, TURN_ON_TEXTS } from "./turn-on-texts.js";

const dialogs = [...PAGE_FEATURES.map((feature) => ({ name: feature, text: TURN_ON_TEXTS[feature] })), { name: "no CLI", text: NO_CLI_TEXT }];

describe("the turn-on texts", () => {
  it("has a dialog for every feature of a page, with the page's title (Show running sessions has no page)", () => {
    expect(PAGE_FEATURES.map((feature) => TURN_ON_TEXTS[feature].title)).toEqual(["Sessions", "MCP servers", "Skills"]);
  });

  it("fits every heading, line, and question in the card at 80 columns (66 characters), so Ink never has to cut one", () => {
    expect(CARD_TEXT_MAX).toBe(66);
    for (const { name, text } of dialogs) {
      for (const line of [text.heading, ...text.lines, text.question]) expect(line.length, `${name}: ${line}`).toBeLessThanOrEqual(CARD_TEXT_MAX);
    }
  });

  it("has a heading, at least one line, and a question for every dialog, and no em dash anywhere", () => {
    for (const { name, text } of dialogs) {
      expect(text.heading, name).not.toBe("");
      expect(text.lines.length, name).toBeGreaterThan(0);
      expect(text.question.endsWith("?"), name).toBe(true);
      for (const line of [text.heading, ...text.lines, text.question]) expect(line, `${name}: ${line}`).not.toContain("\u2014");
    }
  });

  it("says what is kept, and never more than the code keeps", () => {
    expect(TURN_ON_TEXTS.mcp.lines.join(" ")).toContain("server names and types only");
    expect(TURN_ON_TEXTS.skills.lines.join(" ")).toContain("skill names only");
    expect(TURN_ON_TEXTS.sync.lines.join(" ")).toContain("metadata only (titles included), never transcripts");
  });
});
