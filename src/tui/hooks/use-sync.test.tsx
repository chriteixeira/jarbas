import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { TuiData } from "../app.js";
import type { Screen } from "../lib/areas.js";
import { entry, settleLoop } from "../../../test/tui-fixtures.js";
import { useBusy } from "./use-busy.js";
import { joinNotices, SYNC_TEXTS, useSync } from "./use-sync.js";

afterEach(() => { cleanup(); });

type Syncs = ReturnType<typeof useSync>;

interface Options {
  /** The start-up sync runs (and the shell is busy from the first draw, as the app sets it). */
  run?: boolean;
  lead?: readonly string[];
  screen?: Screen;
  /** A running read is in flight. */
  reading?: boolean;
  quitting?: boolean;
}

/**
 * The hook in a component with the real busy state and fakes for everything else. `log` is every call the hook made, in order, so a test pins the order.
 * `reload` answers each call when the test says so.
 */
function draw({ run = false, lead = [], screen = "home", reading = false, quitting = false }: Options = {}) {
  const log: string[] = [];
  const world = { screen, reading, quitting: { current: quitting } };
  const calls: { explicit: boolean; resolve: (data: TuiData) => void; reject: () => void }[] = [];
  const reload = vi.fn((explicit: boolean) => new Promise<TuiData>((resolve, reject) => {
    log.push(`reload:${explicit}`);
    calls.push({ explicit, resolve, reject: () => { reject(new Error("the test failed this reload")); } });
  }));
  const api: { syncs?: Syncs; busy?: ReturnType<typeof useBusy> } = {};
  function Host() {
    const busy = useBusy(run ? "syncing" : undefined);
    const syncs = useSync({
      reload,
      startUp: { run, lead },
      show: {
        setEntries: (entries) => { log.push(`entries:${entries.length}`); },
        setStatus: (text) => { log.push(`status:${text}`); },
        syncLine: {
          running: () => { log.push("line:running"); },
          ended: (data) => { log.push(`line:ended:${data.notices.length}`); },
          failed: (text) => { log.push(`line:failed:${text}`); },
        },
        getScreen: () => world.screen,
      },
      shell: {
        busy: { begin: (kind) => { const taken = busy.begin(kind); log.push(`busy.begin:${kind}:${taken}`); return taken; }, end: () => { log.push("busy.end"); busy.end(); } },
        probe: { abortVersions: (to) => { log.push(`abortVersions:${to}`); }, restartVersions: () => { log.push("restartVersions"); } },
        accounts: { abort: () => { log.push("accounts.abort"); } },
        running: { isReading: () => world.reading },
        quitting: world.quitting,
      },
      reads: { readLimits: () => { log.push("readLimits"); }, readRunning: () => { log.push("readRunning"); } },
    });
    api.syncs = syncs;
    api.busy = busy;
    return <Text>{busy.kind ?? "free"}</Text>;
  }
  const view = render(<Host />);
  const syncs = (): Syncs => { if (!api.syncs) throw new Error("not drawn"); return api.syncs; };
  const busy = (): ReturnType<typeof useBusy> => { if (!api.busy) throw new Error("not drawn"); return api.busy; };
  const answer = (call: number, data: TuiData = { entries: [], notices: [] }): void => { calls[call]?.resolve(data); };
  return { ...view, log, world, reload, calls, syncs, busy, answer };
}

describe("useSync, every sync of the catalog and what follows it", () => {
  it("joins notices with two spaces", () => {
    expect(joinNotices(["a", "b"])).toBe("a  b");
    expect(joinNotices([])).toBe("");
  });

  describe("the start-up sync", () => {
    it("runs after the first draw as a sync that obeys Sync on start (not explicit), while the shell is busy from the first draw", async () => {
      const view = draw({ run: true });
      expect(view.busy().isBusy()).toBe(true); // Before any effect: a key that arrives this early is refused.
      await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
      expect(view.calls[0]?.explicit).toBe(false);
      expect(view.syncs().pending()).toBeDefined();
      await settleLoop();
      expect(view.log).toEqual(["reload:false"]); // No version check, account read, or sync line yet: they wait for the sync to end.
    });

    it("starts the version checks and the account read only after it has ended, in that order, and puts the lead first on the status line", async () => {
      const view = draw({ run: true, lead: ["No sessions here."] });
      await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
      view.answer(0, { entries: [entry()], notices: ["A note."] });
      await vi.waitFor(() => { expect(view.log).toContain("readLimits"); });
      expect(view.log).toEqual(["reload:false", "entries:1", "status:No sessions here.  A note.", "line:ended:1", "busy.end", "restartVersions", "readLimits"]);
      expect(view.syncs().pending()).toBeUndefined();
      expect(view.busy().isBusy()).toBe(false);
    });

    it("with Sync on start off there is no start-up sync: the accounts are read right after the first draw, and no version check restarts", async () => {
      const view = draw({ run: false });
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      await settleLoop();
      expect(view.reload).not.toHaveBeenCalled();
      expect(view.log).toEqual(["readLimits"]);
    });

    it("with a start-up sync the account read waits for it: nothing is read at the first draw", async () => {
      const view = draw({ run: true });
      await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
      await settleLoop();
      expect(view.log).not.toContain("readLimits");
    });

    it("does not start when Jarbas is already quitting", async () => {
      const view = draw({ run: true, quitting: true });
      await settleLoop();
      expect(view.reload).not.toHaveBeenCalled();
      expect(view.syncs().pending()).toBeUndefined();
    });
  });

  describe("`r` (resync)", () => {
    it("takes the shell, then aborts and starts in this order: the sync line, the version checks, the accounts, the running read, the sync", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      view.syncs().resync(true);
      expect(view.log).toEqual(["busy.begin:syncing:true", "line:running", "abortVersions:checking", "accounts.abort", "readRunning", "reload:true"]);
      expect(view.calls[0]?.explicit).toBe(true); // Runs in manual sync mode too.
      expect(view.syncs().pending()).toBeDefined();
    });

    it("leaves the checks that were still running `unknown` for the list's `r`, and does not restart the version checks after it", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      view.syncs().resync(false);
      expect(view.log).toContain("abortVersions:unknown");
      view.answer(0);
      await vi.waitFor(() => { expect(view.log).toContain("readLimits"); });
      expect(view.log).not.toContain("restartVersions");
    });

    it("does nothing while the shell is busy: no second sync, nothing aborted", async () => {
      const view = draw({ run: true });
      await vi.waitFor(() => { expect(view.reload).toHaveBeenCalledOnce(); });
      view.syncs().resync(true);
      await settleLoop();
      expect(view.reload).toHaveBeenCalledOnce();
      expect(view.log).toEqual(["reload:false", "busy.begin:syncing:false"]);
    });

    it("does nothing while a running read is in flight, and does not take the shell", async () => {
      const view = draw({ reading: true });
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.syncs().resync(true);
      await settleLoop();
      expect(view.log).toEqual(["readLimits"]);
      expect(view.reload).not.toHaveBeenCalled();
      expect(view.busy().isBusy()).toBe(false);
    });

    it("a second `r` in the same tick does nothing: the first took the shell", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.syncs().resync(true);
      view.syncs().resync(true);
      expect(view.reload).toHaveBeenCalledOnce();
    });
  });

  describe("what follows a sync", () => {
    it("shows the result, frees the shell, and only then restarts the version checks and reads the accounts", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      void view.syncs().reloadAndShow({ versions: true, explicit: false, limits: true });
      view.answer(0, { entries: [entry(), entry()], notices: [] });
      await vi.waitFor(() => { expect(view.log).toContain("readLimits"); });
      expect(view.log).toEqual(["reload:false", "entries:2", "status:", "line:ended:0", "busy.end", "restartVersions", "readLimits"]);
    });

    it("starts only what the caller asked for: a turn-on's sync restarts no version check and reads no account", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      const done = view.syncs().reloadAndShow({ versions: false, explicit: true, limits: false });
      view.answer(0);
      await done;
      expect(view.log).toEqual(["reload:true", "entries:0", "status:", "line:ended:0", "busy.end"]);
    });

    it("says `Sync finished.` only for an explicit sync that ends in the list with no notice of its own", async () => {
      const cases: { explicit: boolean; screen: Screen; notices: string[]; status: string }[] = [
        { explicit: true, screen: "sessions", notices: [], status: SYNC_TEXTS.synced },
        { explicit: true, screen: "home", notices: [], status: "" },
        { explicit: false, screen: "sessions", notices: [], status: "" },
        { explicit: true, screen: "sessions", notices: ["A note."], status: "A note." },
      ];
      for (const { explicit, screen, notices, status } of cases) {
        const view = draw({ screen });
        await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
        const done = view.syncs().reloadAndShow({ versions: false, explicit, limits: false });
        view.answer(0, { entries: [], notices });
        await done;
        expect(view.log, `${explicit} ${screen} ${notices.join()}`).toContain(`status:${status}`);
        cleanup();
      }
    });

    it("shows the screen as it is when the sync ends, not as it was when it started", async () => {
      const view = draw({ screen: "home" });
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      const done = view.syncs().reloadAndShow({ versions: false, explicit: true, limits: false });
      view.world.screen = "sessions";
      view.answer(0);
      await done;
      expect(view.log).toContain(`status:${SYNC_TEXTS.synced}`);
    });
  });

  describe("a sync that fails", () => {
    it("shows its fixed text on the status line and the sync line, frees the shell, clears what quit waits for, and still starts what follows", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      view.syncs().resync(true);
      expect(view.busy().isBusy()).toBe(true);
      view.calls[0]?.reject();
      await vi.waitFor(() => { expect(view.log).toContain("readLimits"); });
      expect(view.log.slice(view.log.indexOf("reload:true") + 1)).toEqual([
        `status:${SYNC_TEXTS.reloadFailed}`, `line:failed:${SYNC_TEXTS.reloadFailed}`, "busy.end", "restartVersions", "readLimits",
      ]);
      expect(view.log).not.toContain("entries:0");
      expect(view.busy().isBusy()).toBe(false);
      expect(view.syncs().pending()).toBeUndefined();
      expect(view.busy().begin("opening")).toBe(true); // The shell is free for the next key.
    });
  });

  describe("quitting during a sync", () => {
    it("still shows the result and frees the shell, but starts no version check and reads no account", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.log.length = 0;
      view.syncs().resync(true);
      view.world.quitting.current = true;
      view.answer(0, { entries: [entry()], notices: [] });
      await vi.waitFor(() => { expect(view.log).toContain("busy.end"); });
      await settleLoop();
      expect(view.log).toEqual(["busy.begin:syncing:true", "line:running", "abortVersions:checking", "accounts.abort", "readRunning", "reload:true", "entries:1", "status:", "line:ended:0", "busy.end"]);
      expect(view.syncs().pending()).toBeUndefined();
    });

    it("keeps the reload in `pending` until it has ended, for quit to wait for", async () => {
      const view = draw();
      await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
      view.syncs().resync(true);
      const pending = view.syncs().pending();
      expect(pending).toBeDefined();
      let ended = false;
      void pending?.then(() => { ended = true; });
      await settleLoop();
      expect(ended).toBe(false);
      view.answer(0);
      await pending;
      expect(ended).toBe(true);
    });
  });

  it("holds a save for quit to wait for, until the save says it is over (`track`, `untrack`)", async () => {
    const view = draw();
    await vi.waitFor(() => { expect(view.log).toEqual(["readLimits"]); });
    const saving = Promise.resolve();
    view.syncs().track(saving);
    expect(view.syncs().pending()).toBe(saving);
    view.syncs().untrack();
    expect(view.syncs().pending()).toBeUndefined();
  });
});
