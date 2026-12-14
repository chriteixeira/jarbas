import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, cleanupUntilExit, press, pressUntil, settleLoop } from "../../test/tui-fixtures.js";
import { drawApp, fakeAccounts, onHome } from "../../test/home-app-fixtures.js";
import type { AccountResult } from "../inventory/account/account-read.js";
import type { SetupChoice } from "../config/setup.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** Every CLI and every feature checked, Show usage limits included. */
const LIMITS: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills", "running", "limits"] };
const codex = (fiveHours: number): AccountResult => ({
  state: "read", outcome: "read",
  account: {
    type: "subscription", service: "chatgpt", email: "codex.user@example.com", organization: "Codex workspace", plan: "plus",
    limits: [{ usedPercent: fiveHours, windowDurationMins: 300 }, { usedPercent: 17, windowDurationMins: 10080 }],
  },
});
const FAILED: AccountResult = { state: "read", outcome: "failed" };
/** What follows the Sessions count in a CLI's row of Home's table (its limit cells), with the panel's padding and border taken off, or "" with none. */
const limitCells = (view: { lines: () => string[] }, label: string): string =>
  / {2}\d+ {2}(.*?) *│$/.exec(view.lines().find((line) => line.slice(4).startsWith(`${label} `)) ?? "")?.[1] ?? "";
/** The column header of Home's table, with the panel's padding and border taken off. */
const header = (view: { lines: () => string[] }): string => view.lines().find((line) => line.startsWith("│   Agent "))?.replace(/^│ {3}/, "").replace(/ *│$/, "") ?? "";

/** Home's `r`, then the read that follows the sync, answered with `result` for Codex and ended. */
async function refresh(view: ReturnType<typeof drawApp>, accounts: ReturnType<typeof fakeAccounts>, run: number, result: AccountResult): Promise<void> {
  await press(view.stdin, "r"); // Once: `r` is not a key to repeat.
  await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(run + 1); });
  accounts.answer(run, "codex", result);
  accounts.end(run);
}

describe("App, the usage limit columns on Home", () => {
  it("draws the limits in the row of each CLI the store has them for, with no email or organisation, and empty cells for the others", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "codex", codex(42));
    accounts.end(0);
    await vi.waitFor(() => { expect(limitCells(view, "Codex")).toBe("42%   17%"); });
    expect(header(view)).toMatch(/ Sessions {2}5h {4}Week$/);
    expect(limitCells(view, "Claude")).toBe(""); // Nothing read for it.
    expect(limitCells(view, "OpenCode")).toBe(""); // No reader.
    expect(view.frame()).not.toMatch(/example\.com|Codex workspace|Plus/);
  });

  it("draws no limit column while Show usage limits is off, even when an overview has read the account into the store", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ accounts: accounts.read }); // `SAVED_SETUP`: every feature but Show usage limits.
    await view.homeLive();
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ Codex /); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answerOnly(0, codex(42));
    await vi.waitFor(() => { expect(view.frame()).toContain("42% used"); }); // The overview has it.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(header(view)).toMatch(/ Sessions$/);
    expect(view.frame()).not.toMatch(/ 5h |42%/);
  });

  it("keeps the numbers of a failed refresh with a ! on Home and a red note on the overview, and the next good read clears them", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "codex", codex(42));
    accounts.end(0);
    await vi.waitFor(() => { expect(limitCells(view, "Codex")).toBe("42%   17%"); });
    await view.homeLive();
    await refresh(view, accounts, 1, FAILED);
    await vi.waitFor(() => { expect(limitCells(view, "Codex")).toBe("42%   17%  !"); });
    expect(view.frame()).not.toMatch(/failed|read \d/); // No other failure text on Home.
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ Codex /); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-2)).toMatch(/^ Refresh failed at \d\d:\d\d\. Showing the numbers read at \d\d:\d\d\.$/); });
    expect(view.frame()).toContain("42% used");
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledTimes(2); // A kept account starts no read of the overview's own.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    await refresh(view, accounts, 2, codex(81));
    await vi.waitFor(() => { expect(limitCells(view, "Codex")).toBe("81%   17%"); });
  });
});
