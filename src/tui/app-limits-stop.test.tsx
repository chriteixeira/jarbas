import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { SetupChoice } from "../config/setup.js";
import type { PrepareOpen } from "../launch/open.js";
import type { ResumeCommand } from "../launch/command.js";
import { CTRL_C, KITTY, NO_PROBES, SAVED_SETUP, cleanupUntilExit, enterArea, press, renderUntilExit, settleLoop } from "../../test/tui-fixtures.js";
import { NO_TERMINALS } from "../../test/terminal-fixtures.js";
import { FOLDER, fakeAccounts, here, listLive } from "../../test/home-app-fixtures.js";
import { App } from "./app.js";

afterEach(() => { cleanupUntilExit(); });

const LIMITS: SetupChoice = { clis: ["claude-code", "codex", "opencode"], features: ["sync", "mcp", "skills", "running", "limits"] };
const COMMAND: ResumeCommand = { command: "/opt/jarbas-test/bin/claude", args: ["--resume", "abc"], cwd: FOLDER };

/**
 * The real app (`renderUntilExit`, so its exit value is seen), with `setup` (Show usage limits on by default: the read starts after the first draw) and
 * an account read that ends only when the test says so, even after an abort.
 */
async function drawWithRead(setup: SetupChoice = LIMITS) {
  const accounts = fakeAccounts({ holdOnAbort: true });
  const items: CatalogEntry[] = [here("Alpha"), here("Beta")];
  const prepare = vi.fn<PrepareOpen>(async () => ({ command: COMMAND, program: "claude" }));
  const tree = (
    <App
      {...SAVED_SETUP} setup={setup} entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={async () => ""} prepare={prepare}
      terminals={NO_TERMINALS} {...NO_PROBES} accounts={accounts.read} height={24} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }}
    />
  );
  const view = renderUntilExit(tree);
  if (setup === LIMITS) await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
  let exited = false;
  const exit = view.waitUntilExit().then((value) => { exited = true; return value; });
  return { view, tree, accounts, exit, exited: () => exited };
}

describe("App, the account read when Jarbas leaves", () => {
  it("aborts the read on quit and exits only once it has ended (its child gone)", async () => {
    const { view, accounts, exit, exited } = await drawWithRead();
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(accounts.runs[0]?.signal.aborted).toBe(true); });
    await settleLoop();
    expect(exited()).toBe(false);
    accounts.end(0);
    expect(await exit).toBeUndefined();
  });

  it("does not wait on a second quit", async () => {
    const { view, accounts, exit } = await drawWithRead();
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(accounts.runs[0]?.signal.aborted).toBe(true); });
    await press(view.stdin, CTRL_C);
    expect(await exit).toBeUndefined();
    expect(accounts.runs[0]?.ended).toBe(false);
  });

  it("waits on quit too for a read that was aborted before and has not ended yet: an overview's own read, left mid-way", async () => {
    const { view, tree, accounts, exit, exited } = await drawWithRead({ ...LIMITS, features: ["sync"] });
    const frame = (): string => view.frame();
    await vi.waitFor(() => {
      if (!/│ ❯ Codex /.test(frame())) view.stdin.write("k");
      expect(frame()).toMatch(/│ ❯ Codex /);
    });
    await press(view.stdin, KITTY.enter);
    await vi.waitFor(() => { expect(accounts.read).toHaveBeenCalledOnce(); });
    expect(accounts.runs[0]?.only).toBe("codex");
    view.rerender(tree);
    await press(view.stdin, KITTY.escape);
    await vi.waitFor(() => { expect(accounts.runs[0]?.signal.aborted).toBe(true); }); // Left mid-way: aborted, still ending.
    await press(view.stdin, CTRL_C);
    await settleLoop();
    expect(exited()).toBe(false);
    accounts.end(0);
    expect(await exit).toBeUndefined();
  });

  it("stops the read, and waits until it has ended, before it leaves to run a session and quit", async () => {
    const { view, tree, accounts, exit, exited } = await drawWithRead();
    await enterArea(view, tree);
    await listLive({ stdin: view.stdin, lines: () => view.frame().split("\n") });
    await press(view.stdin, KITTY.ctrlEnter); // Once: it is not a key to repeat.
    await vi.waitFor(() => { expect(accounts.runs[0]?.signal.aborted).toBe(true); });
    await settleLoop();
    expect(exited()).toBe(false);
    accounts.end(0);
    expect(await exit).toEqual({ launch: { command: COMMAND, program: "claude" } });
  });
});
