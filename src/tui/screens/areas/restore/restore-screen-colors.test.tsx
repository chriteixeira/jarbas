import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `setup-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { ENTER, press } from "../../../../../test/tui-fixtures.js";
import { drawList, drawRestore, openList, project, scanOf, searchWith } from "../../../../../test/restore-fixtures.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const YELLOW = `${ESC}[33m`;
const DIM = `${ESC}[2m`;
const INVERSE = `${ESC}[7m`;
const NO_COLOR = `${ESC}[39m`;
const strip = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");
const lineWith = (lines: string[], text: string): string => lines.find((line) => strip(line).includes(text)) ?? "";

describe("the Restore list colours", () => {
  it("draws only the words `folder not found` in the warning colour, and the comma before them and its space in the row's own colour", async () => {
    const view = await drawList();
    const row = lineWith(view.lines(), "/old/place");
    expect(row).toContain(`2.5 MB, ${YELLOW}folder not found${NO_COLOR}`);
    expect(row).not.toContain(`${YELLOW},`);
    expect(row).not.toContain(`${YELLOW} `);
    expect(row.split(YELLOW)).toHaveLength(2);
  });

  it("draws the note in no colour on the selected row, where the row is inverse", async () => {
    const view = await drawList();
    await press(view.stdin, "j");
    await vi.waitFor(() => { expect(strip(lineWith(view.lines(), "/old/place"))).toContain("│ ❯ [ ]"); });
    expect(lineWith(view.lines(), "/old/place")).not.toContain(YELLOW);
  });

  it("draws no button while nothing is checked, and the button in the Jarbas green under the panel once something is, inverse with the focus", async () => {
    const view = await drawList();
    expect(strip(view.frame())).not.toContain("[ Restore");
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(strip(lineWith(view.lines(), "[ Restore"))).toBe("    [ Restore 1 project ]"); });
    expect(lineWith(view.lines(), "[ Restore")).toContain(`${GREEN}[ Restore 1 project ]${NO_COLOR}`);
    expect(lineWith(view.lines(), "[ Restore")).not.toContain(INVERSE);
    await press(view.stdin, "j", "j");
    await vi.waitFor(() => { expect(strip(lineWith(view.lines(), "[ Restore"))).toBe("  ❯ [ Restore 1 project ]"); });
    expect(lineWith(view.lines(), "[ Restore")).toContain(INVERSE);
    expect(lineWith(view.lines(), "[ Restore")).toContain(`${GREEN}[ Restore 1 project ]${NO_COLOR}`);
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("Restore now?"); });
  });

  it("draws the mark of a folder Jarbas found dim, and how many were found in the warning colour, the lead in the row's own colour", async () => {
    const view = drawRestore({ existing: ["/work/app"] });
    await openList(view, scanOf([project("/work/app"), project("/old/bga"), project("/old/lib")]), { ask: true });
    await searchWith(view, { bga: ["/home/me/bga"], lib: ["/home/me/a/lib", "/home/me/b/lib"] });
    expect(lineWith(view.lines(), "/old/bga")).toContain(`1.5 KB ${DIM}(found)`);
    expect(lineWith(view.lines(), "/old/bga")).not.toContain(YELLOW);
    expect(lineWith(view.lines(), "/old/lib")).toContain(`1.5 KB, ${YELLOW}2 folders found${NO_COLOR}`);
  });

  it("draws the status line's resting text dim", async () => {
    const view = await drawList();
    expect(view.lines().at(-2)?.startsWith(`${DIM} Only Claude Code can be restored now.`)).toBe(true);
  });
});
