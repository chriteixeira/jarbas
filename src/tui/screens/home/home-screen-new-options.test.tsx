import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/home-screen-fixtures.js";
import { UPDATE_COMMANDS } from "../../../update/install-method.js";
import { cellWidth } from "../../../text.js";

afterEach(() => { cleanup(); });

const NPM = { version: "0.0.2", command: UPDATE_COMMANDS.npm } as const;
const LINE = " On: Show usage limits. 4 Settings";
const UPDATE = " Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest";

describe("HomeScreen, the new options line", () => {
  it("draws, at 80 by 24, one line under the update line that names the options with their Setup labels and the Settings key", () => {
    const lines = draw({ update: NPM, newOptions: ["limits"] }).lines();
    expect(lines.slice(2, 6)).toEqual([" Find your sessions and keep an eye on your coding agents.", UPDATE, LINE, ""]);
    expect(lines[6]).toMatch(/^╭─ Agents /);
    expect(draw({ newOptions: ["running", "limits", "checkUpdates"] }).lines()).toContain(" On: Show running sessions, Show usage limits, Check for updates. 4 Settings");
  });

  it("is not there without options: the page is exactly the page as before", () => {
    expect(draw({ newOptions: [] }).lines()).toEqual(draw().lines());
    expect(draw({ update: NPM, newOptions: [] }).lines()).toEqual(draw({ update: NPM }).lines());
  });

  it("goes on a short terminal after the CLI table and the update line, and before an area: the update line goes first", () => {
    const areasOnly = draw({ update: NPM, newOptions: ["limits"], height: 5 }).lines().join("\n");
    expect(areasOnly).not.toContain("On: ");
    const one = draw({ update: NPM, newOptions: ["limits"], height: 6 }).lines();
    expect(one).toContain(LINE);
    expect(one.join("\n")).not.toContain("is available");
    expect(one.filter((line) => /\d · /.test(line))).toHaveLength(4);
    const two = draw({ update: NPM, newOptions: ["limits"], height: 7 }).lines();
    expect(two).toEqual(expect.arrayContaining([LINE, UPDATE]));
    expect(two.join("\n")).not.toContain("Claude");
    expect(draw({ update: NPM, newOptions: ["limits"], height: 8 }).lines().join("\n")).toContain("Claude");
  });

  it("is cut to the width with an ellipsis, never wrapped", () => {
    const narrow = draw({ newOptions: ["running", "limits"], width: 30 }).lines();
    expect(narrow.filter((line) => line.includes("On: "))).toEqual([" On: Show running sessions, S…"]);
    for (const line of narrow) expect(cellWidth(line)).toBeLessThanOrEqual(30);
  });
});
