import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import type { CatalogEntry } from "../catalog/catalog.js";
import type { PrepareOpen } from "../launch/open.js";
import type { VersionProbe, VersionUpdate } from "../inventory/probe.js";
import type { ResumeCommand } from "../launch/command.js";
import { realProbe } from "../../test/real-version-probe.js";
import { CTRL_C, KITTY, NO_PROBES, SAVED_SETUP, enterArea, press, renderUntilExit, cleanupUntilExit } from "../../test/tui-fixtures.js";
import { FOLDER, drawApp, here, listLive } from "../../test/home-app-fixtures.js";
import { App } from "./app.js";

// Records every `exit(...)` the app calls, so a test can tell "quit" (`undefined`) from "leave with a command" (`{ launch }`), also when
// the second call comes after the first has already ended the app.
const inkExits = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("ink", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ink")>();
  return {
    ...actual,
    useApp: () => {
      const app = actual.useApp();
      return { ...app, exit: (value?: unknown) => { inkExits.calls.push(value); app.exit(value as Error | undefined); } };
    },
  };
});

beforeEach(() => { inkExits.calls.length = 0; });
afterEach(() => { cleanup(); cleanupUntilExit(); });

describe("App version checks that outlive Home, leaving with a command", () => {
  const HANG = { hang: true, ignoreTerm: true } as const;
  /** Two of these (SIGTERM, then SIGKILL) are 400 ms: longer than a key press, shorter than the 700 ms wait before a handoff. */
  const SLOW_GRACE_MS = 200;
  const TWO = (): CatalogEntry[] => [here("Alpha"), here("Beta")];
  const FULL_STOP = { signals: [["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"], ["SIGTERM", "SIGKILL"]], exited: [true, true, true], handlers: 0 };

  /** The real app (`renderUntilExit`), whose `prepare` hands back a command, taken from Home to the list over three hanging checks. */
  async function leavingWithChecksRunning(real: ReturnType<typeof realProbe>) {
    const command: ResumeCommand = { command: "/opt/jarbas-test/bin/claude", args: ["--resume", "abc"], cwd: FOLDER };
    const prepare = vi.fn<PrepareOpen>(async () => ({ command, program: "claude" }));
    const items = TWO();
    let ended = false;
    const tracked: VersionProbe = async (onUpdate: (update: VersionUpdate) => void, signal) => { await real.probe(onUpdate, signal); ended = true; };
    const tree = (
      <App
        {...SAVED_SETUP} entries={items} notices={[]} reload={async () => ({ entries: items, notices: [] })} open={async () => ""} prepare={prepare}
        tmux={{ available: false, reason: "not inside tmux" }} openTmux={async () => ""}
        iterm={{ available: false, reason: "not in iTerm2" }} openIterm={async () => ""}
        versions={tracked} mcp={NO_PROBES.mcp} skills={NO_PROBES.skills} account={NO_PROBES.account} height={24} width={80} timeZone="UTC" home="/home/me" scope={{ folder: FOLDER, mode: "path" }}
      />
    );
    const view = renderUntilExit(tree);
    await vi.waitFor(() => { expect(real.fake.children).toHaveLength(3); });
    await enterArea(view, tree);
    const lines = (): string[] => view.frame().split("\n");
    await listLive({ stdin: view.stdin, lines });
    return { view, command, prepare, checksEnded: () => ended };
  }

  it("has stopped every check before it leaves to run a session and quit", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS); // Stopping takes 400 ms: still going when Ctrl+Enter is pressed.
    const { view, command, prepare } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter); // Once: it is not a key to repeat.
    expect(await view.waitUntilExit()).toEqual({ launch: { command, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    // At the moment Jarbas exits with its command, every check has been stopped for good, SIGKILL included: an exit that only
    // signalled them (SIGTERM, which they ignore) would leave them alive for the terminal's new owner.
    expect(real.state()).toEqual(FULL_STOP);
  });

  it("ignores a second Ctrl+Enter written during the wait for the checks to stop: one prepare, one launch", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const { view, command, prepare } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter);
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, KITTY.ctrlEnter, KITTY.ctrlEnter);
    expect(await view.waitUntilExit()).toEqual({ launch: { command, program: "claude" } });
    expect(prepare).toHaveBeenCalledOnce();
    expect(inkExits.calls).toEqual([{ launch: { command, program: "claude" } }]);
  });

  it("does not leave with a command when Jarbas is quit during the wait for the checks to stop", async () => {
    const real = realProbe(HANG, SLOW_GRACE_MS);
    const { view, prepare, checksEnded } = await leavingWithChecksRunning(real);
    await press(view.stdin, KITTY.ctrlEnter);
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C); // During the 400 ms wait.
    expect(await view.waitUntilExit()).toBeUndefined();
    // The checks end; the macrotask after that lets the wait's continuation (all microtasks) run, and it must not exit with the command.
    await vi.waitFor(() => { expect(checksEnded()).toBe(true); });
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    expect(inkExits.calls).toEqual([undefined]);
  });

  it("does not leave with a command when Jarbas is quit while the check of Ctrl+Enter is still running", async () => {
    const command: ResumeCommand = { command: "/opt/jarbas-test/bin/claude", args: ["--resume", "abc"], cwd: FOLDER };
    let finish: (prepared: Awaited<ReturnType<PrepareOpen>>) => void = () => undefined;
    const prepare = vi.fn<PrepareOpen>(() => new Promise((resolve) => { finish = resolve; }));
    const view = drawApp({ prepare, entries: TWO() });
    await enterArea(view, view.tree);
    await listLive(view);
    await press(view.stdin, KITTY.ctrlEnter); // Once: it is not a key to repeat.
    await vi.waitFor(() => { expect(prepare).toHaveBeenCalledOnce(); });
    await press(view.stdin, CTRL_C);
    await vi.waitFor(() => { expect(inkExits.calls).toEqual([undefined]); });
    finish({ command, program: "claude" });
    await prepare.mock.results[0]?.value; // The app awaits this same promise first, so its continuation has started by now.
    // What follows is only microtasks (the wait for the checks to stop): a fixed number of turns lets all of them run.
    for (let turn = 0; turn < 20; turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
    expect(inkExits.calls).toEqual([undefined]);
  });
});
