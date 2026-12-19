import { afterEach, describe, expect, it, vi } from "vitest";

// Ink colours through chalk, which decides its level when it is first loaded: force true colour before anything imports it, so
// the frames carry the escape sequences and the tests can see where a colour starts and ends (as `setup-screen-colors.test.tsx` does).
vi.hoisted(() => { process.env.FORCE_COLOR = "3"; });

import { cleanup } from "ink-testing-library";
import { ENTER, press } from "../../../../../test/tui-fixtures.js";
import { drawList } from "../../../../../test/restore-fixtures.js";

afterEach(() => { cleanup(); });

const ESC = "\u001B";
const GREEN = `${ESC}[38;2;111;168;106m`;
const YELLOW = `${ESC}[33m`;
const DIM = `${ESC}[2m`;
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

  it("draws the Restore row dim, with its note, while nothing is checked, and in the Jarbas green once something is", async () => {
    const view = await drawList();
    expect(lineWith(view.lines(), "[ Restore ]")).toContain(`${DIM}[ Restore ]  check a project first`);
    const dim = lineWith(view.lines(), "[ Restore ]");
    expect(dim.slice(dim.indexOf(DIM), dim.indexOf(`${ESC}[22m`))).not.toContain(GREEN);
    await press(view.stdin, " ");
    await vi.waitFor(() => { expect(strip(lineWith(view.lines(), "[ Restore"))).toContain("[ Restore 1 project ]"); });
    expect(lineWith(view.lines(), "[ Restore")).toContain(`${GREEN}[ Restore 1 project ]${NO_COLOR}`);
    expect(lineWith(view.lines(), "[ Restore")).not.toContain(DIM);
    await press(view.stdin, "j", "j", ENTER);
    await vi.waitFor(() => { expect(view.frame()).toContain("Restore now?"); });
  });
});
