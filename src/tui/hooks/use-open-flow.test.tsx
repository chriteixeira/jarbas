import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { CatalogEntry } from "../../catalog/catalog.js";
import type { LaunchRequest } from "../../launch/open.js";
import type { OpenRequest, TerminalActionId } from "../../launch/terminal.js";
import { entry, settleLoop } from "../../../test/tui-fixtures.js";
import { useBusy } from "./use-busy.js";
import { useOpenFlow } from "./use-open-flow.js";

afterEach(() => { cleanup(); });

type Flow = ReturnType<typeof useOpenFlow>;
type Prepared = LaunchRequest | { refusal: string };

const OPENED = "claude exited with code 0.";
const HANDOFF_FAILED = "Cannot open: the terminal could not be handed over.";
const GONE = "Cannot open: this session no longer exists in Claude Code.";
const TMUX_OPENED = "Opened in a new tmux window.";
const ITERM_OPENED = "Opened in a new iTerm2 tab.";

/** A promise the test settles when it says so. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const request = (session: CatalogEntry): LaunchRequest => ({
  command: { command: "/usr/local/bin/claude", args: ["--resume", session.nativeSessionId], cwd: session.projectPath },
  program: "claude",
});

interface Options {
  /** What "Here"'s `open` does: hand the terminal over (as a check that passed does), or answer a refusal without a handoff. */
  here?: "handoff" | "refuse";
}

/**
 * The hook in a component with the real busy state and fakes for everything else. `log` is every call the hook made, in order, so a test pins the order.
 * Each stop and each `prepare` waits until the test settles it (`stops`, `prepares`). The fake `open` calls the handoff it is given, as the real one
 * does once its checks passed, and turns a refused handoff into the fixed text, as the real one does.
 */
function draw({ here = "handoff" }: Options = {}) {
  const log: string[] = [];
  const world = { quitting: { current: false } };
  const stops: { name: string; resolve: () => void }[] = [];
  const prepares: ReturnType<typeof deferred<Prepared>>[] = [];
  const stop = (name: string) => (): Promise<void> => {
    log.push(name);
    const gate = deferred<undefined>();
    stops.push({ name, resolve: () => { gate.resolve(undefined); } });
    return gate.promise.then(() => undefined);
  };
  const open = vi.fn(async (_session: CatalogEntry, handoff: (run: () => Promise<void>) => Promise<void>): Promise<string> => {
    log.push("open");
    if (here === "refuse") return GONE;
    try {
      await handoff(async () => { log.push("run"); });
    } catch {
      log.push("handoff refused");
      return HANDOFF_FAILED;
    }
    return OPENED;
  });
  const prepare = vi.fn((): Promise<Prepared> => {
    log.push("prepare");
    const gate = deferred<Prepared>();
    prepares.push(gate);
    return gate.promise;
  });
  const action = (id: TerminalActionId, text: string) => ({
    id,
    label: id,
    open: vi.fn((sent: OpenRequest): Promise<string> => { log.push(`action:${id}:${JSON.stringify(sent)}`); return Promise.resolve(text); }),
  });
  const tmux = action("tmux-window", TMUX_OPENED);
  const iterm = action("iterm-tab", ITERM_OPENED);
  const api: { flow?: Flow; busy?: ReturnType<typeof useBusy> } = {};
  function Host() {
    const busy = useBusy(undefined);
    const flow = useOpenFlow({
      targets: { open, prepare, terminals: [{ actions: [tmux] }, { actions: [iterm] }] },
      terminal: {
        suspend: async (run) => { log.push("suspend"); await run(); log.push("resumed"); },
        leave: (launch) => { log.push(`leave:${launch.program}:quitting=${String(world.quitting.current)}`); },
      },
      shell: {
        busy: {
          begin: (kind) => { const taken = busy.begin(kind); log.push(`busy.begin:${kind}:${taken}`); return taken; },
          end: () => { log.push("busy.end"); busy.end(); },
        },
        probe: { abortVersions: (to) => { log.push(`abortVersions:${to}`); }, stop: stop("probe.stop") },
        accounts: { abort: () => { log.push("accounts.abort"); }, stop: stop("accounts.stop") },
        running: { stop: stop("running.stop") },
        updates: { abort: () => { log.push("updates.abort"); } },
        quitting: world.quitting,
      },
      show: { setStatus: (text) => { log.push(`status:${text}`); } },
      reads: { readLimits: () => { log.push("readLimits"); } },
    });
    api.flow = flow;
    api.busy = busy;
    return <Text>{`busy:${busy.kind ?? "-"}`}</Text>;
  }
  const view = render(<Host />);
  const flow = (): Flow => { if (!api.flow) throw new Error("not drawn"); return api.flow; };
  const busy = (): ReturnType<typeof useBusy> => { if (!api.busy) throw new Error("not drawn"); return api.busy; };
  const resolveStops = (): void => { for (const each of stops.splice(0)) each.resolve(); };
  return { ...view, log, world, stops, prepares, resolveStops, open, prepare, tmux, iterm, flow, busy };
}

const STOPS = ["updates.abort", "probe.stop", "running.stop", "accounts.stop"];

describe("useOpenFlow, the guard", () => {
  it("takes the shell in the same tick, then aborts the version checks and the account read before the open starts any program", () => {
    const view = draw();
    void view.flow().openTarget("here", entry());
    expect(view.busy().isBusy()).toBe(true);
    // All in the same tick: `open` runs up to its handoff, which aborts the update check and starts every stop before its first await.
    expect(view.log).toEqual(["busy.begin:opening:true", "abortVersions:unknown", "accounts.abort", "open", ...STOPS]);
  });

  it("is refused while the shell is busy: nothing is aborted, checked, or opened", async () => {
    const view = draw();
    expect(view.busy().begin("syncing")).toBe(true);
    await view.flow().openTarget("here", entry());
    await view.flow().openTarget("here-quit", entry());
    await settleLoop();
    expect(view.log).toEqual(["busy.begin:opening:false", "busy.begin:opening:false"]);
    expect(view.busy().isBusy()).toBe(true); // Still the sync's: a refused open never frees it.
  });

  it("a second key in the same tick opens nothing: the first took the shell", () => {
    const view = draw();
    const session = entry();
    void view.flow().openTarget("here", session);
    void view.flow().openTarget("tmux-window", session);
    expect(view.open).toHaveBeenCalledOnce();
    expect(view.prepare).not.toHaveBeenCalled();
    expect(view.log.filter((line) => line.startsWith("busy.begin"))).toEqual(["busy.begin:opening:true", "busy.begin:opening:false"]);
  });
});

describe("useOpenFlow, Here (the handoff)", () => {
  it("hands the terminal over only once every stop has ended", async () => {
    const view = draw();
    void view.flow().openTarget("here", entry());
    expect(view.stops.map((each) => each.name)).toEqual(["probe.stop", "running.stop", "accounts.stop"]);
    view.stops[0]?.resolve();
    view.stops[1]?.resolve();
    await settleLoop();
    expect(view.log).not.toContain("suspend"); // The account read's stop has not ended: resolving it would hand over.
    view.stops[2]?.resolve();
    await vi.waitFor(() => { expect(view.log).toContain("suspend"); });
  });

  it("on return: reads every CLI's account, then shows the open's line and frees the shell", async () => {
    const view = draw();
    void view.flow().openTarget("here", entry());
    view.log.length = 0;
    view.resolveStops();
    await vi.waitFor(() => { expect(view.log).toContain("busy.end"); });
    expect(view.log).toEqual(["suspend", "run", "resumed", "readLimits", `status:${OPENED}`, "busy.end"]);
    expect(view.busy().isBusy()).toBe(false);
  });

  it("a quit before the handoff refuses it at once: nothing is stopped or handed over, and the shell is freed", async () => {
    const view = draw();
    view.world.quitting.current = true;
    await view.flow().openTarget("here", entry());
    expect(view.log).toEqual(["busy.begin:opening:true", "abortVersions:unknown", "accounts.abort", "open", "handoff refused", `status:${HANDOFF_FAILED}`, "busy.end"]);
  });

  it("a quit while the stops run refuses the handoff: the native CLI never takes the terminal, and nothing is read after", async () => {
    const view = draw();
    const opening = view.flow().openTarget("here", entry());
    view.log.length = 0;
    view.world.quitting.current = true;
    view.resolveStops();
    await opening;
    expect(view.log).toEqual(["handoff refused", `status:${HANDOFF_FAILED}`, "busy.end"]);
  });

  it("a failed open shows its fixed text and frees the shell", async () => {
    const view = draw({ here: "refuse" });
    await view.flow().openTarget("here", entry());
    expect(view.log).toEqual(["busy.begin:opening:true", "abortVersions:unknown", "accounts.abort", "open", `status:${GONE}`, "busy.end"]);
    expect(view.busy().isBusy()).toBe(false);
  });
});

describe("useOpenFlow, Here, quit Jarbas after", () => {
  it("checks, aborts the update check, waits for every stop, then sets the quit flag and leaves with the command: the shell stays busy", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("here-quit", session);
    expect(view.log).toEqual(["busy.begin:opening:true", "abortVersions:unknown", "accounts.abort", "prepare"]);
    view.log.length = 0;
    view.prepares[0]?.resolve(request(session));
    await vi.waitFor(() => { expect(view.stops).toHaveLength(3); });
    expect(view.log).toEqual(STOPS);
    view.log.length = 0;
    view.resolveStops();
    await opening;
    // The quit flag is set before the exit: nothing may start or draw once Ink unmounts.
    expect(view.log).toEqual(["leave:claude:quitting=true"]);
    expect(view.busy().isBusy()).toBe(true);
    await settleLoop();
    expect(view.log).not.toContain("busy.end");
  });

  it("a quit while the stops run leaves nothing behind it: no exit with the command, and the shell is freed", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("here-quit", session);
    view.prepares[0]?.resolve(request(session));
    await vi.waitFor(() => { expect(view.stops).toHaveLength(3); });
    view.log.length = 0;
    view.world.quitting.current = true;
    view.resolveStops();
    await opening;
    expect(view.log).toEqual(["busy.end"]);
  });

  it("a refused check shows its fixed text and frees the shell: nothing is stopped and Jarbas stays", async () => {
    const view = draw();
    const opening = view.flow().openTarget("here-quit", entry());
    view.log.length = 0;
    view.prepares[0]?.resolve({ refusal: GONE });
    await opening;
    expect(view.log).toEqual([`status:${GONE}`, "busy.end"]);
    expect(view.busy().isBusy()).toBe(false);
  });
});

describe("useOpenFlow, a terminal's action (tmux, iTerm2)", () => {
  it("tmux: after the checks, sends the checked command and the request `open-native` rebuilds it from, shows the line, and frees the shell; nothing is stopped or handed over", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("tmux-window", session);
    view.log.length = 0;
    const checked = request(session);
    view.prepares[0]?.resolve(checked);
    await opening;
    const sent: OpenRequest = { command: checked.command, native: { cwd: session.projectPath, provider: "claude-code", id: session.nativeSessionId, cliPath: "/usr/local/bin/claude" } };
    expect(view.log).toEqual([`action:tmux-window:${JSON.stringify(sent)}`, `status:${TMUX_OPENED}`, "busy.end"]);
    expect(view.iterm.open).not.toHaveBeenCalled();
  });

  it("iTerm2: the row's own action opens it, not another terminal's", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("iterm-tab", session);
    view.prepares[0]?.resolve(request(session));
    await opening;
    expect(view.iterm.open).toHaveBeenCalledOnce();
    expect(view.tmux.open).not.toHaveBeenCalled();
    expect(view.log.slice(-2)).toEqual([`status:${ITERM_OPENED}`, "busy.end"]);
  });

  it("a quit while the checks run starts no terminal action, and the shell is freed", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("tmux-window", session);
    view.log.length = 0;
    view.world.quitting.current = true;
    view.prepares[0]?.resolve(request(session));
    await opening;
    expect(view.log).toEqual(["busy.end"]);
    expect(view.tmux.open).not.toHaveBeenCalled();
  });

  it("an id no terminal has opens nothing and frees the shell", async () => {
    const view = draw();
    const session = entry();
    const opening = view.flow().openTarget("tmux-pane", session);
    view.log.length = 0;
    view.prepares[0]?.resolve(request(session));
    await opening;
    expect(view.log).toEqual(["busy.end"]);
  });

  it("a check that throws still frees the shell", async () => {
    const view = draw();
    const opening = view.flow().openTarget("tmux-window", entry());
    view.prepares[0]?.reject(new Error("the test failed this check"));
    await expect(opening).rejects.toThrow("the test failed this check");
    expect(view.log.at(-1)).toBe("busy.end");
    expect(view.busy().isBusy()).toBe(false);
  });
});
