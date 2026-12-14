import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ENTER, ESCAPE, FIRST_START, enterArea, cleanupUntilExit, press, pressUntil, settleLoop } from "../../test/tui-fixtures.js";
import { drawApp, fakeAccounts, here, listLive, onHome, setupLive } from "../../test/home-app-fixtures.js";
import type { AccountResult } from "../inventory/account/account-read.js";
import type { SetupChoice } from "../config/setup.js";
import type { OpenSession } from "../launch/open.js";
import type { TuiData } from "./app.js";

afterEach(() => { cleanup(); cleanupUntilExit(); });

/** Every CLI and every feature checked, Show usage limits included. */
const LIMITS: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills", "running", "limits"] };
/** Both windows Home shows, so the walk below draws Home's limit lines too. */
const WINDOWS = [{ usedPercent: 42, windowDurationMins: 300 }, { usedPercent: 17, windowDurationMins: 10080 }];
const CLAUDE: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "claude", email: "claude.user@example.com", organization: "Claude org", plan: "max", limits: WINDOWS } };
const CODEX: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "chatgpt", email: "codex.user@example.com", organization: "Codex workspace", plan: "plus", limits: WINDOWS } };
const TWO = () => [here("Alpha"), here("Beta")];

/** A reload the test ends: the sync runs until `finish` is called. */
function heldReload() {
  const finishers: ((data: TuiData) => void)[] = [];
  const reload = vi.fn(() => new Promise<TuiData>((resolve) => { finishers.push(resolve); }));
  return { reload, finish: (data: TuiData = { entries: TWO(), notices: [] }): void => { for (const finish of finishers.splice(0)) finish(data); } };
}

const value = (view: { lines: () => string[] }, label: string): string => {
  const line = view.lines().find((candidate) => candidate.startsWith(`│ ${label} `));
  return line === undefined ? "" : line.slice(2 + label.length).replace(/│$/, "").trim();
};
const onCodex = (view: { lines: () => string[] }): boolean => view.lines().some((line) => line.startsWith("╭─ Codex ─"));

/** Home, the Codex row selected with the real Up key, then its overview with the real Enter, ready for keys. */
async function openCodex(view: ReturnType<typeof drawApp>): Promise<void> {
  await view.homeLive();
  await pressUntil(view.stdin, "k", () => { expect(view.selected()).toMatch(/^│ ❯ Codex /); });
  await press(view.stdin, ENTER);
  await vi.waitFor(() => { expect(onCodex(view)).toBe(true); });
  view.rerender(view.tree);
}

describe("App, when the accounts of every CLI are read (Show usage limits)", () => {
  it("reads every allowed CLI once after the first draw when there is no start-up sync, and never on a timer", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    expect(accounts.runs[0]?.only).toBeUndefined();
    accounts.answer(0, "claude-code", CLAUDE);
    accounts.answer(0, "codex", CODEX);
    accounts.end(0);
    await view.homeLive();
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledOnce();
  });

  it("starts only once the start-up sync has ended, never beside it (the sync starts `codex app-server` too)", async () => {
    const accounts = fakeAccounts();
    const held = heldReload();
    drawApp({ setup: LIMITS, syncOnMount: true, reload: held.reload, accounts: accounts.read });
    await vi.waitFor(() => { expect(held.reload).toHaveBeenCalledOnce(); });
    await settleLoop();
    expect(accounts.read).not.toHaveBeenCalled();
    held.finish();
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
  });

  it("reads nothing while Show usage limits is off, also on r; the overview then reads its own CLI as before", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ accounts: accounts.read }); // `SAVED_SETUP`: every feature but Show usage limits.
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledTimes(2); }); // After the sync ended.
    await settleLoop();
    expect(accounts.read).not.toHaveBeenCalled();
  });

  it("reads nothing before the first save, then every allowed CLI once, after the save's refresh (and its sync) has ended", async () => {
    const accounts = fakeAccounts();
    const held = heldReload();
    const view = drawApp({ ...FIRST_START, reload: held.reload, accounts: accounts.read });
    await setupLive(view);
    await settleLoop();
    expect(accounts.read).not.toHaveBeenCalled();
    await press(view.stdin, ENTER); // The screen's defaults: Show usage limits is checked.
    await vi.waitFor(() => { expect(held.reload).toHaveBeenCalledOnce(); });
    await settleLoop();
    expect(accounts.read).not.toHaveBeenCalled(); // Never beside the sync.
    held.finish();
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    expect(accounts.runs[0]?.only).toBeUndefined();
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledOnce();
  });

  it("reads nothing after a save with Show usage limits unchecked", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ ...FIRST_START, accounts: accounts.read });
    await setupLive(view); // The focus is on Check for updates, the last option.
    await press(view.stdin, "k", "k", " ");
    await vi.waitFor(() => { expect(view.lines().some((line) => /\[ \] Show usage limits/.test(line))).toBe(true); });
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
    await vi.waitFor(() => { expect(view.versions.probe).toHaveBeenCalledOnce(); }); // The refresh after the save has ended.
    await settleLoop();
    expect(accounts.read).not.toHaveBeenCalled();
  });

  it("on r on Home, aborts the read in flight and reads again only once that sync has ended", async () => {
    const accounts = fakeAccounts();
    const held = heldReload();
    const view = drawApp({ setup: LIMITS, reload: held.reload, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(held.reload).toHaveBeenCalledOnce(); });
    expect(accounts.runs[0]?.signal.aborted).toBe(true);
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledOnce();
    held.finish();
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(2); });
    expect(accounts.runs[1]?.only).toBeUndefined();
  });

  it("on r in Sessions, reads again once that sync has ended", async () => {
    const accounts = fakeAccounts();
    const held = heldReload();
    const view = drawApp({ setup: LIMITS, entries: TWO(), reload: held.reload, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.end(0);
    await view.homeLive();
    await enterArea(view, view.tree);
    await listLive(view);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(held.reload).toHaveBeenCalledOnce(); });
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledOnce();
    held.finish();
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(2); });
  });

  it("shows a CLI on its overview at once when the store has it, and starts no read of its own", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "claude-code", CLAUDE);
    accounts.answer(0, "codex", CODEX);
    accounts.end(0);
    await openCodex(view);
    await vi.waitFor(() => { expect(value(view, "Account")).toBe("codex.user@example.com (Codex workspace)"); });
    await settleLoop();
    expect(accounts.read).toHaveBeenCalledOnce();
  });

  it("waits for the read of every CLI when it has not reached this one yet: `reading`, then the answer, with no second read", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "claude-code", CLAUDE);
    await openCodex(view);
    expect(view.lines()).toContain("│ reading                                                                      │");
    expect(view.lines().at(-1)).toBe(" esc home");
    accounts.answer(0, "codex", CODEX);
    accounts.end(0);
    await vi.waitFor(() => { expect(value(view, "Plan")).toBe("Plus"); });
    // Leaving does not stop a read of every CLI: only an overview's own read.
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    expect(accounts.runs[0]?.signal.aborted).toBe(false);
    expect(accounts.read).toHaveBeenCalledOnce();
  });

  it("offers no r on an overview while the read of every CLI is still on another one, and r there then starts nothing", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "codex", CODEX); // Codex is in; the read goes on (the fake does not end it).
    await openCodex(view);
    await vi.waitFor(() => { expect(value(view, "Plan")).toBe("Plus"); });
    expect(view.lines().at(-1)).toBe(" esc home");
    await press(view.stdin, "r");
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); }); // The page took the r before this Escape.
    expect(accounts.read).toHaveBeenCalledOnce();
    accounts.answer(0, "claude-code", CLAUDE);
    accounts.end(0);
    await view.homeLive();
    await press(view.stdin, ENTER);
    await vi.waitFor(() => { expect(view.lines().at(-1)).toBe(" esc home · r refresh"); });
    view.rerender(view.tree);
    await press(view.stdin, "r");
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(2); });
    expect(accounts.runs[1]?.only).toBe("codex");
  });

  it("stops the read, and waits until it has ended, before the terminal is handed over, and reads again once the terminal is back", async () => {
    const accounts = fakeAccounts({ holdOnAbort: true });
    const atHandoff: boolean[] = [];
    const open = vi.fn<OpenSession>(async (_entry, handoff) => {
      await handoff(async () => { atHandoff.push(accounts.runs[0]?.ended ?? false); });
      return "opened";
    });
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read, open });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    await view.homeLive();
    await enterArea(view, view.tree);
    await listLive(view);
    await press(view.stdin, ENTER); // Once: Enter is not a key to repeat.
    await vi.waitFor(() => { expect(accounts.runs[0]?.signal.aborted).toBe(true); }); // The open aborts it first.
    await settleLoop();
    expect(atHandoff).toEqual([]); // The handoff waits for the read to end.
    accounts.end(0); // It ends, as the real one does once its child is stopped.
    await vi.waitFor(() => { expect(atHandoff).toEqual([true]); });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledTimes(2); });
    expect(accounts.runs[1]?.only).toBeUndefined();
  });

  it("shows the email and the organisation on the overview only: no other frame ever has them", async () => {
    const accounts = fakeAccounts();
    const view = drawApp({ setup: LIMITS, entries: TWO(), accounts: accounts.read });
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    accounts.answer(0, "claude-code", CLAUDE);
    accounts.answer(0, "codex", CODEX);
    accounts.end(0);
    await view.homeLive();
    await vi.waitFor(() => { expect(view.frame()).toMatch(/│ {3}Claude .* 42% [\s\S]*│ {3}Codex .* 42% /); }); // Home's limit cells, in the walk.
    for (const key of ["1", "2", "3", "4"]) {
      await enterArea(view, view.tree, key);
      await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
      await view.homeLive();
    }
    await openCodex(view);
    await vi.waitFor(() => { expect(view.frame()).toContain("codex.user@example.com (Codex workspace)"); });
    await pressUntil(view.stdin, ESCAPE, () => { expect(onHome(view)).toBe(true); });
    const secrets = /example\.com|Claude org|Codex workspace/;
    const withSecret = view.frames.filter((frame) => secrets.test(frame));
    expect(withSecret.length).toBeGreaterThan(0);
    for (const frame of withSecret) expect(frame).toMatch(/╭─ Codex ─[\s\S]*╭─ Account ─/);
  });
});
