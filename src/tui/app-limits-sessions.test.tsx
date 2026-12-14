import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, cleanupUntilExit, enterArea, press, pressUntil } from "../../test/tui-fixtures.js";
import { drawApp, fakeAccounts, fakeRunning, here, listLive, onHome } from "../../test/home-app-fixtures.js";
import type { AccountResult } from "../inventory/account/account-read.js";
import type { SetupChoice } from "../config/setup.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** Every CLI and every feature checked, Show usage limits included. */
const LIMITS: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills", "running", "limits"] };
const TWO = () => [here("Alpha"), here("Beta")];
const read = (service: "claude" | "chatgpt", email: string, organization: string, fiveHours: number, week: number): AccountResult => ({
  state: "read", outcome: "read",
  account: { type: "subscription", service, email, organization, plan: "max", limits: [{ usedPercent: fiveHours, windowDurationMins: 300 }, { usedPercent: week, windowDurationMins: 10080 }] },
});
const claude = (fiveHours: number, week = 17): AccountResult => read("claude", "claude.user@example.com", "Claude org", fiveHours, week);
const codex = (fiveHours: number, week = 17): AccountResult => read("chatgpt", "codex.user@example.com", "Codex workspace", fiveHours, week);
const FAILED: AccountResult = { state: "read", outcome: "failed" };
const ACCOUNT_TEXT = /example\.com|Claude org|Codex workspace/;

/** The Sessions status line: the line above the key hints. */
const statusRow = (view: { lines: () => string[] }): string => view.lines().at(-2) ?? "";
const onSessions = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.startsWith("╭─ Sessions"));

/** The app's first read of every CLI, answered with `answers` and ended, and Home's limit cells drawn from it. */
async function firstRead(view: ReturnType<typeof drawApp>, accounts: ReturnType<typeof fakeAccounts>, answers: { claude?: AccountResult; codex?: AccountResult }): Promise<void> {
  await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
  if (answers.claude) accounts.answer(0, "claude-code", answers.claude);
  if (answers.codex) accounts.answer(0, "codex", answers.codex);
  accounts.end(0);
  await vi.waitFor(() => { expect(view.lines().filter((line) => /^│ [ ❯] (Claude|Codex) .* \d+% /.test(line))).toHaveLength(Object.keys(answers).length); });
  await view.homeLive();
}

describe("App, the usage warning on the Sessions status line", () => {
  it("shows each window at 80% or more of every CLI the store has, joined, never for OpenCode, and never an email or organisation in any frame", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read });
    await firstRead(view, accounts, { claude: claude(85), codex: codex(12, 96) });
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(statusRow(view)).toBe("Claude Code 5h 85% · Codex week 96%"); });
    expect(statusRow(view)).not.toMatch(/OpenCode/); // OpenCode has no reader: it never has limits to show.
    expect(view.frames.filter((frame) => frame.includes("Codex week 96%")).length).toBeGreaterThan(0); // The frames checked below include the warning.
    expect(view.frames.filter((frame) => /Codex .* 12% .* 96%/.test(frame)).length).toBeGreaterThan(0); // And Home's limit cells.
    for (const frame of view.frames) expect(frame).not.toMatch(ACCOUNT_TEXT);
  });

  it("shows nothing below 80%: the status line is blank, as without limits", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read });
    await firstRead(view, accounts, { claude: claude(79, 79) });
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(onSessions(view)).toBe(true); });
    expect(statusRow(view)).toBe("");
  });

  it("shows nothing while Show usage limits is off, even when an overview has read the account into the store", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ entries: TWO(), accounts: accounts.read }); // `SAVED_SETUP`: every feature but Show usage limits.
    await view.homeLive();
    await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ Codex /); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answerOnly(0, codex(97));
    await vi.waitFor(() => { expect(view.frame()).toContain("97% used"); }); // The overview has it.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(onSessions(view)).toBe(true); });
    expect(statusRow(view)).toBe("");
  });

  it("still warns from the numbers kept after a failed refresh, with no failure note in Sessions", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read });
    await firstRead(view, accounts, { codex: codex(90) });
    await press(view.stdin, "r"); // Home's `r`: its sync leaves no status line in Sessions. Once: `r` is not a key to repeat.
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(2); });
    accounts.answer(1, "codex", FAILED);
    accounts.end(1);
    await vi.waitFor(() => { expect(view.frame()).toMatch(/Codex .* 90% .* ! +│/); }); // Home marks it.
    await view.homeLive();
    await enterArea(view, view.tree);
    await vi.waitFor(() => { expect(statusRow(view)).toBe("Codex 5h 90%"); });
    expect(view.frame()).not.toContain("failed");
  });

  it("shows beside the running read's spinner while it runs, and alone again when it ends", async () => {
    const accounts = fakeAccounts();
    const running = fakeRunning();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read, running: running.read });
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledOnce(); });
    running.answer(0, []);
    await firstRead(view, accounts, { claude: claude(95) });
    await enterArea(view, view.tree); // Opening Sessions from Home reads the running sessions again.
    await vi.waitFor(() => { expect(running.read).toHaveBeenCalledTimes(2); });
    await vi.waitFor(() => { expect(statusRow(view)).toMatch(/^ [⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Reading running sessions\.\.\. +Claude Code 5h 95%$/); });
    expect(statusRow(view)).toHaveLength(80);
    running.answer(1, []);
    await vi.waitFor(() => { expect(statusRow(view)).toBe("Claude Code 5h 95%"); });
  });

  it("shows beside the status message after r in the list, on the same row, right-aligned", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read });
    await firstRead(view, accounts, { claude: claude(85), codex: codex(12, 96) });
    await enterArea(view, view.tree);
    await listLive(view);
    await vi.waitFor(() => { expect(statusRow(view)).toBe("Claude Code 5h 85% · Codex week 96%"); });
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(statusRow(view)).toMatch(/^Sync finished\. +Claude Code 5h 85% · Codex week 96%$/); });
    expect(statusRow(view)).toHaveLength(80);
  });
});
