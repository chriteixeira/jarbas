import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { draw } from "../../../../test/home-screen-fixtures.js";
import { UPDATE_COMMANDS } from "../../../update/install-method.js";
import { cellWidth } from "../../../text.js";
import { ENTER, press } from "../../../../test/tui-fixtures.js";

afterEach(() => { cleanup(); });

const NPM = { version: "0.0.2", command: UPDATE_COMMANDS.npm } as const;

describe("HomeScreen, the update line", () => {
  it("draws, at 80 by 24, one line under the logo and the tagline, above the Agents panel", () => {
    expect(draw({ update: NPM }).lines()).toEqual([
      "   █ ▄▀█ █▀█ █▄▄ ▄▀█ █▀",
      " █▄█ █▀█ █▀▄ █▄█ █▀█ ▄█  0.0.0",
      " Find your sessions and keep an eye on your coding agents.",
      " Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest",
      "",
      "╭─ Agents ─────────────────────────────────────────────────────────────────────╮",
      "│   Agent                  Version               Sessions                      │",
      "│   Claude                 2.1.150                     12                      │",
      "│   Codex                  not checked                  3                      │",
      "│   OpenCode experimental  not found                    0                      │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      " Sync: finished at 10:05",
      "╭──────────────────────────────────────────────────────────────────────────────╮",
      "│ ❯ 1 · Sessions (15)                                                          │",
      "│   2 · MCP servers                                                            │",
      "│   3 · Skills                                                                 │",
      "│   4 · Settings                                                               │",
      "│   5 · Restore                                                                │",
      "╰──────────────────────────────────────────────────────────────────────────────╯",
      "", "", "",
      " Browse your catalog's sessions and open one in its native CLI.",
      " enter open · r sync · ? details · ↑↓ jk move · q quit",
    ]);
  });

  it("is not there without a newer version: the page is exactly the page as before", () => {
    const without = draw().lines();
    expect(without.join("\n")).not.toContain("is available");
    expect(without[11]).toBe("╭──────────────────────────────────────────────────────────────────────────────╮");
  });

  it("names pnpm's command, or none for a source clone", () => {
    expect(draw({ update: { version: "1.2.3", command: UPDATE_COMMANDS.pnpm } }).lines()).toContain(" Jarbas 1.2.3 is available. Update: pnpm add -g jarbas@latest");
    expect(draw({ update: { version: "1.2.3", command: undefined } }).lines()).toContain(" Jarbas 1.2.3 is available.");
  });

  it("is cut to the width, never wrapped, and goes before an area does on a short terminal", () => {
    const narrow = draw({ update: NPM, width: 30 }).lines();
    expect(narrow.filter((line) => line.includes("Jarbas 0.0.2"))).toEqual([" Jarbas 0.0.2 is available. U…"]);
    for (const line of narrow) expect(cellWidth(line)).toBeLessThanOrEqual(30);
    const short = draw({ update: NPM, height: 6 }).lines(); // The hints and the five areas only.
    expect(short.join("\n")).not.toContain("is available");
    expect(short.filter((line) => /\d · /.test(line))).toHaveLength(5);
    expect(draw({ update: NPM, height: 7 }).lines()).toContain(" Jarbas 0.0.2 is available. Update: npm install -g jarbas@latest");
  });

  it("takes the agent row's place when only one more line fits, and the selection stays on the areas: Up never selects the agent it pushed out", async () => {
    const view = draw({ update: NPM, width: 30, height: 7 });
    await vi.waitFor(() => { expect(view.lines()[0]).toBe(" Jarbas 0.0.2 is available. U…"); });
    expect(view.lines().join("\n")).not.toContain("Claude");
    await press(view.stdin, "k", "k", ENTER);
    await vi.waitFor(() => { expect(view.onOpenArea).toHaveBeenCalledWith("sessions"); });
    expect(view.onOpenAgent).not.toHaveBeenCalled();
  });
});
