import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, KITTY, press, pressUntil, cleanupUntilExit, settleLoop } from "../../test/tui-fixtures.js";
import { drawApp, onHome } from "../../test/home-app-fixtures.js";
import type { AccountResult } from "../inventory/account/account-read.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

const ROW = { "claude-code": "Claude", codex: "Codex" } as const;
const onCodex = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.startsWith("╭─ Codex ─") || line.trim() === "Codex");
const value = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.startsWith(`│ ${label} `));
  return line === undefined ? "" : line.slice(2 + label.length).replace(/│$/, "").trim();
};
const CHATGPT: AccountResult = {
  state: "read", outcome: "read",
  account: { type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name", plan: "plus", limits: [{ usedPercent: 42, windowDurationMins: 300 }] },
};
const FAILED = " The account and usage limits could not be read.";
/** The status line above the hints, with the spinner's frame (it turns with real time) taken out. */
const status = (view: { lines: () => string[] }): string => (view.lines().at(-2) ?? "").replace(/^ [^ ] /, " ");

/** Home, with `provider`'s row selected by the real Up key, ready for the Enter that opens its overview. */
async function onRow(view: ReturnType<typeof drawApp>, provider: keyof typeof ROW): Promise<void> {
  await view.homeLive();
  await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(new RegExp(`^│ ❯ ${ROW[provider]} `)); });
}

/** Codex's overview, opened with the real Enter, ready for keys. */
async function openCodex(view: ReturnType<typeof drawApp>): Promise<void> {
  await onRow(view, "codex");
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(onCodex(view)).toBe(true); });
  view.rerender(view.tree);
}

async function drawCodex(props: Parameters<typeof drawApp>[0] = {}) {
  const view = drawApp(props);
  await openCodex(view);
  return view;
}

// Show usage limits is off in these (`SAVED_SETUP`): the store holds nothing until an overview reads its own CLI.
describe("App, the account on an overview", () => {
  it("asks for Codex's account when its overview opens with nothing read yet, draws the fields empty and says so, then fills them", async () => {
    const view = await drawCodex();
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    expect(view.accounts.runs[0]?.only).toBe("codex");
    expect(value(view, "Account")).toBe("-");
    expect(value(view, "Plan")).toBe("-");
    expect(view.lines()).toContain("│ reading                                                                      │");
    expect(view.lines().at(-1)).toBe(" esc home"); // No `r` while the read runs.
    view.versions.emit(0, { provider: "codex", installed: true, method: "homebrew" });
    view.versions.emit(0, { provider: "codex", version: { state: "version", version: "0.167.2" } });
    view.mcp.emit(0, { state: "read", "claude-code": { state: "off" }, codex: { state: "no-file" } });
    view.skills.emit(0, { state: "read", "claude-code": { state: "off" }, codex: { state: "read", unreadable: false, skills: [] } });
    await vi.waitFor(() => { expect(status(view)).toBe(" Reading the Codex account and limits..."); });
    view.accounts.answerOnly(0, CHATGPT);
    await vi.waitFor(() => { expect(value(view, "Account")).toBe("name@example.com (Workspace name)"); });
    expect(value(view, "Plan")).toBe("Plus");
    expect(value(view, "5-hour")).toBe("████████░░░░░░░░░░░░  42% used");
    expect(view.lines().at(-2)).toBe(""); // Nothing runs: the status line is blank.
    expect(view.lines().at(-1)).toBe(" esc home · r refresh");
    // Read once per opening, never again while the page is open: a later update of the page asks nothing more.
    view.versions.emit(0, { provider: "codex", installed: true, method: "npm" });
    await vi.waitFor(() => { expect(value(view, "Installed")).toBe("yes, with npm"); });
    expect(view.accounts.read).toHaveBeenCalledOnce();
  });

  it("says on the status line that the read failed, keeps the fields `-`, and the other rows as usual", async () => {
    const view = await drawCodex();
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    view.accounts.answerOnly(0, { state: "read", outcome: "failed" });
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe(FAILED); });
    expect(view.lines()[0]).toMatch(/^╭─ Codex ─/); // No line at the top.
    expect([value(view, "Account"), value(view, "Plan")]).toEqual(["-", "-"]);
    expect(value(view, "Sessions")).toBe("0");
  });

  it("keeps the account when the page is left, and shows it at once, reading nothing, the next time the page opens", async () => {
    const view = await drawCodex();
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    view.accounts.answerOnly(0, CHATGPT);
    await vi.waitFor(() => { expect(value(view, "Plan")).toBe("Plus"); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(view.frame()).not.toContain("example.com"); // Home shows no email.
    await view.homeLive();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(value(view, "Account")).toBe("name@example.com (Workspace name)"); }); // At once: the first frame of the page.
    await settleLoop();
    expect(view.accounts.read).toHaveBeenCalledOnce();
  });

  it("reads the account again on r, only that CLI, keeps the old values meanwhile, and hides r while it reads", async () => {
    const view = await drawCodex();
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    view.accounts.answerOnly(0, CHATGPT);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" esc home · r refresh"); });
    view.rerender(view.tree);
    await press(view.stdin, "r"); // Once: a second r would be ignored anyway, but it is the key the test is about.
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledTimes(2); });
    expect(view.accounts.runs[1]?.only).toBe("codex");
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" esc home"); });
    expect(value(view, "Plan")).toBe("Plus");
    view.accounts.answerOnly(1, { state: "read", outcome: "read", account: { type: "subscription", service: "chatgpt", plan: "pro" } });
    await vi.waitFor(() => { expect(value(view, "Plan")).toBe("Pro"); });
    expect(view.lines().at(-1)).toBe(" esc home · r refresh");
  });

  it("asks for Claude Code's own account on its page, never Codex's, and nothing for a Codex that is not checked", async () => {
    const claude = drawApp();
    await onRow(claude, "claude-code");
    await press(claude.stdin, ENTER);
    await vi.waitFor(() => { expect(claude.accounts.read).toHaveBeenCalledOnce(); });
    expect(claude.accounts.runs[0]?.only).toBe("claude-code");
    claude.accounts.answerOnly(0, { state: "read", outcome: "read", account: { type: "subscription", service: "claude", email: "name@example.com", plan: "max", limits: [{ usedPercent: 81, windowDurationMins: 10080, model: "opus" }] } });
    await vi.waitFor(() => { expect(value(claude, "Account")).toBe("name@example.com"); });
    expect(value(claude, "Plan")).toBe("Max");
    expect(value(claude, "Weekly Opus")).toBe("████████████████░░░░  81% used");
    await pressUntil(claude.stdin, ESCAPE, () => { expect(onHome(claude)).toBe(true); });
    expect(claude.frame()).not.toContain("example.com"); // Kept in the store, shown on the overview only.
    cleanup();

    const unchecked = await drawCodex({ setup: { clis: ["claude-code"], features: ["sync", "mcp", "skills"] } });
    expect(unchecked.frame()).toContain("Codex is not checked in Settings.");
    expect(unchecked.lines().at(-1)).toBe(" esc home"); // No `r` without the account panels.
    await press(unchecked.stdin, "r");
    await pressUntil(unchecked.stdin, ESCAPE, () => { expect(onHome(unchecked)).toBe(true); });
    expect(unchecked.accounts.read).not.toHaveBeenCalled();
  });

  it("starts one read for an Enter and an Escape in one tick: the Escape does not reach the page that has not drawn yet, and the next Escape stops the page's own read", async () => {
    const view = drawApp();
    await onRow(view, "codex");
    for (const key of [ENTER, KITTY.escape]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onCodex(view)).toBe(true); });
    view.rerender(view.tree);
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // The overview takes keys.
    expect(view.accounts.read).toHaveBeenCalledOnce();
    expect(view.accounts.runs[0]?.signal.aborted).toBe(true);
  });

  it("does not reopen the page for an Enter in the same tick as the Escape that left it", async () => {
    const view = await drawCodex();
    await vi.waitFor(() => { expect(view.accounts.read).toHaveBeenCalledOnce(); });
    for (const key of [KITTY.escape, ENTER]) view.stdin.write(key);
    await vi.waitFor(() => { expect(onHome(view)).toBe(true); });
    await view.homeLive();
    expect(view.accounts.read).toHaveBeenCalledOnce();
    expect(onCodex(view)).toBe(false);
  });
});
