import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { Provider } from "../../catalog/catalog.js";
import type { SetupChoice, SetupDraft } from "../../config/setup.js";
import type { Screen } from "../lib/areas.js";
import { settleLoop } from "../../../test/tui-fixtures.js";
import { useBusy } from "./use-busy.js";
import { useSetupSave } from "./use-setup-save.js";

afterEach(() => { cleanup(); });

type Saves = ReturnType<typeof useSetupSave>;

const FAILED = "The setup could not be saved.";
const CLIS: Provider[] = ["claude-code"];
const SAVED: SetupChoice = { clis: CLIS, features: ["running"] };
const DRAFT: SetupDraft = { clis: CLIS, features: ["sync", "limits"], syncOnStart: false, checkUpdates: true };

interface Options {
  /** The saved choice at the start. Absent reads as the first start. */
  saved?: SetupChoice | undefined;
  screen?: Screen;
  quitting?: boolean;
  /** The sync mode and update check stored at start. */
  stored?: { syncOnStart: boolean; checkUpdates: boolean };
}

/**
 * The hook in a component with the real busy state and fakes for everything else. `log` is every call the hook made, in order, so a test pins the order.
 * `saveSetup` and `reloadAndShow` answer each call when the test says so.
 */
function draw(options: Options = {}) {
  const { screen = "home", quitting = false, stored = { syncOnStart: true, checkUpdates: false } } = options;
  const log: string[] = [];
  // `saved: undefined` is the first start, so the default applies only when the key is absent.
  const world = { saved: "saved" in options ? options.saved : SAVED, screen, quitting: { current: quitting } };
  const writes: { resolve: () => void; reject: () => void }[] = [];
  const saveSetup = vi.fn((...args: [SetupChoice, boolean?, boolean?]) => new Promise<void>((resolve, reject) => {
    log.push(`saveSetup:${JSON.stringify(args)}`);
    writes.push({ resolve, reject: () => { reject(new Error("the test failed this save")); } });
  }));
  const reloads: { resolve: () => void }[] = [];
  const tracked: { current: Promise<void> | undefined } = { current: undefined };
  const api: { saves?: Saves; busy?: ReturnType<typeof useBusy> } = {};
  function Host() {
    const busy = useBusy(undefined);
    const saves = useSetupSave({
      write: { saveSetup, failedText: FAILED },
      stored,
      saved: { get: () => world.saved, set: (choice) => { log.push(`saved:${JSON.stringify(choice)}`); world.saved = choice; } },
      screen: { get: () => world.screen, goTo: (next) => { log.push(`goTo:${next}`); world.screen = next; } },
      shell: {
        busy: {
          begin: (kind) => { const taken = busy.begin(kind); log.push(`busy.begin:${kind}:${taken}`); return taken; },
          end: () => { log.push("busy.end"); busy.end(); },
          change: (kind) => { log.push(`busy.change:${kind}`); busy.change(kind); },
        },
        probe: {
          abortVersions: (to) => { log.push(`abortVersions:${to}`); },
          enter: (next) => { log.push(`probe.enter:${next}`); },
          leave: (from) => { log.push(`probe.leave:${from}`); },
        },
        accounts: { abort: () => { log.push("accounts.abort"); } },
        quitting: world.quitting,
      },
      show: { syncLine: { running: () => { log.push("line:running"); } }, optionsSeen: () => { log.push("optionsSeen"); } },
      syncs: {
        track: (started) => { log.push("track"); tracked.current = started; },
        untrack: () => { log.push("untrack"); tracked.current = undefined; },
        reloadAndShow: (args) => new Promise<void>((resolve) => {
          log.push(`reloadAndShow:${JSON.stringify(args)}`);
          reloads.push({ resolve });
        }),
      },
    });
    api.saves = saves;
    api.busy = busy;
    return <Text>{`setup:${saves.setupNotice ?? "-"} prompt:${saves.promptNotice ?? "-"} mode:${String(saves.syncOnStart)} updates:${String(saves.checkUpdates)}`}</Text>;
  }
  const view = render(<Host />);
  const saves = (): Saves => { if (!api.saves) throw new Error("not drawn"); return api.saves; };
  const busy = (): ReturnType<typeof useBusy> => { if (!api.busy) throw new Error("not drawn"); return api.busy; };
  return { ...view, log, world, saveSetup, writes, reloads, tracked, saves, busy };
}

describe("useSetupSave, the Setup screen's save", () => {
  it("takes the shell in the same tick, then writes the choice with the mode and the update check, and registers for quit to wait on", () => {
    const view = draw();
    view.saves().save(DRAFT);
    expect(view.busy().isBusy()).toBe(true);
    // `track` comes after the write starts: the save is an async function that runs up to its first await before `track` gets its promise.
    expect(view.log).toEqual(["busy.begin:saving:true", `saveSetup:${JSON.stringify([{ clis: CLIS, features: ["sync", "limits"] }, false, true])}`, "track"]);
    expect(view.tracked.current).toBeDefined();
  });

  it("is refused while the shell is busy: nothing is written, tracked, or cleared", async () => {
    const view = draw();
    expect(view.busy().begin("opening")).toBe(true);
    view.saves().save(DRAFT);
    await settleLoop();
    expect(view.log).toEqual(["busy.begin:saving:false"]);
    expect(view.saveSetup).not.toHaveBeenCalled();
    expect(view.tracked.current).toBeUndefined();
  });

  it("a second Enter in the same tick does nothing: the first took the shell", () => {
    const view = draw();
    view.saves().save(DRAFT);
    view.saves().save(DRAFT);
    expect(view.saveSetup).toHaveBeenCalledOnce();
    expect(view.log.filter((line) => line === "track")).toHaveLength(1);
  });

  it("after the write: saves the choice, ends the new-options line, shows the sync line, aborts the checks and the account read, goes Home, then changes to syncing, then reloads", async () => {
    const view = draw({ saved: undefined, screen: "settings" });
    view.saves().save(DRAFT);
    view.log.length = 0;
    view.writes[0]?.resolve();
    await vi.waitFor(() => { expect(view.reloads).toHaveLength(1); });
    expect(view.log).toEqual([
      `saved:${JSON.stringify({ clis: CLIS, features: ["sync", "limits"] })}`,
      "optionsSeen",
      "line:running",
      "abortVersions:checking",
      "accounts.abort",
      "goTo:home",
      "busy.change:syncing",
      `reloadAndShow:${JSON.stringify({ versions: true, explicit: false, limits: true })}`,
    ]);
    expect(view.busy().isBusy()).toBe(true); // The sync frees the shell when it ends, not the save.
    expect(view.busy().kind).toBe("syncing");
    expect(view.tracked.current).toBeDefined();
  });

  it("shows the sync mode and the update check the save wrote, and keeps the stored ones until then", async () => {
    const view = draw({ stored: { syncOnStart: true, checkUpdates: false } });
    expect(view.lastFrame()).toContain("mode:true updates:false");
    view.saves().save(DRAFT);
    await settleLoop();
    expect(view.lastFrame()).toContain("mode:true updates:false"); // Not before the write has ended.
    view.writes[0]?.resolve();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("mode:false updates:true"); });
  });

  it("when the write fails: shows its fixed text on the Setup screen only, frees the shell, clears what quit waits for, and changes nothing else", async () => {
    const view = draw({ screen: "settings" });
    view.saves().save(DRAFT);
    view.log.length = 0;
    view.writes[0]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`setup:${FAILED}`); });
    expect(view.log).toEqual(["busy.end", "untrack"]);
    expect(view.lastFrame()).toContain("prompt:-");
    expect(view.busy().isBusy()).toBe(false);
    expect(view.tracked.current).toBeUndefined();
    expect(view.lastFrame()).toContain("mode:true updates:false");
    expect(view.busy().begin("saving")).toBe(true); // The shell is free for the second try.
  });

  it("a new save clears the failure text of the last one, and the screen can clear it when the user leaves", async () => {
    const view = draw();
    view.saves().save(DRAFT);
    view.writes[0]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`setup:${FAILED}`); });
    view.saves().save(DRAFT);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("setup:-"); });
    view.writes[1]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`setup:${FAILED}`); });
    view.saves().clearSetupNotice();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("setup:-"); });
  });

  describe("quitting during the write", () => {
    it("a write that succeeds changes nothing and starts no sync, and the shell stays busy: nothing may draw or take a key while Jarbas exits", async () => {
      const view = draw();
      view.saves().save(DRAFT);
      view.log.length = 0;
      view.world.quitting.current = true;
      view.writes[0]?.resolve();
      await view.tracked.current;
      await settleLoop();
      expect(view.log).toEqual([]);
      expect(view.busy().isBusy()).toBe(true);
      expect(view.world.saved).toEqual(SAVED);
      expect(view.reloads).toHaveLength(0);
    });

    it("a write that fails still frees the shell and clears what quit waits for", async () => {
      const view = draw();
      view.saves().save(DRAFT);
      view.log.length = 0;
      view.world.quitting.current = true;
      view.writes[0]?.reject();
      await view.tracked.current;
      expect(view.log).toEqual(["busy.end", "untrack"]);
      expect(view.busy().isBusy()).toBe(false);
    });
  });
});

describe("useSetupSave, a turn-on prompt's save", () => {
  it("takes the shell, writes the saved choice with the feature added and nothing else (the mode and the update check stay as they are), and registers for quit", () => {
    const view = draw();
    view.saves().turnOn("mcp");
    expect(view.log).toEqual(["busy.begin:saving:true", `saveSetup:${JSON.stringify([{ clis: CLIS, features: ["running", "mcp"] }])}`, "track"]);
    expect(view.busy().isBusy()).toBe(true);
  });

  it("does nothing with no saved choice, and without taking the shell", async () => {
    const view = draw({ saved: undefined });
    view.saves().turnOn("mcp");
    await settleLoop();
    expect(view.log).toEqual([]);
    expect(view.busy().isBusy()).toBe(false);
  });

  it("is refused while the shell is busy", async () => {
    const view = draw();
    expect(view.busy().begin("syncing")).toBe(true);
    view.saves().turnOn("mcp");
    await settleLoop();
    expect(view.log).toEqual(["busy.begin:saving:false"]);
    expect(view.saveSetup).not.toHaveBeenCalled();
  });

  it("a second Enter in the same tick does nothing: the first took the shell", () => {
    const view = draw();
    view.saves().turnOn("mcp");
    view.saves().turnOn("mcp");
    expect(view.saveSetup).toHaveBeenCalledOnce();
  });

  describe("for the sessions page (feature sync)", () => {
    it("saves the choice, shows the sync line, aborts the checks and the account read, changes to syncing, and syncs as `r` does: explicit, no version checks, no account read", async () => {
      const view = draw({ screen: "sessions" });
      view.saves().turnOn("sync");
      view.log.length = 0;
      view.writes[0]?.resolve();
      await vi.waitFor(() => { expect(view.reloads).toHaveLength(1); });
      expect(view.log).toEqual([
        `saved:${JSON.stringify({ clis: CLIS, features: ["running", "sync"] })}`,
        "line:running",
        "abortVersions:unknown",
        "accounts.abort",
        "busy.change:syncing",
        `reloadAndShow:${JSON.stringify({ versions: false, explicit: true, limits: false })}`,
      ]);
      expect(view.busy().isBusy()).toBe(true); // The sync ends it.
      expect(view.tracked.current).toBeDefined();
    });

    it("does not go Home, end the new-options line, or touch the stored mode: it is not a Settings save", async () => {
      const view = draw({ screen: "sessions" });
      view.saves().turnOn("sync");
      view.writes[0]?.resolve();
      await vi.waitFor(() => { expect(view.reloads).toHaveLength(1); });
      expect(view.log).not.toContain("goTo:home");
      expect(view.log).not.toContain("optionsSeen");
      expect(view.lastFrame()).toContain("mode:true updates:false");
    });
  });

  describe("for another page (mcp, skills)", () => {
    it("saves the choice, frees the shell, clears what quit waits for, and starts that area's read again while its page is shown", async () => {
      const view = draw({ screen: "mcp" });
      view.saves().turnOn("mcp");
      view.log.length = 0;
      view.writes[0]?.resolve();
      await view.tracked.current;
      await vi.waitFor(() => { expect(view.log).toContain("probe.enter:mcp"); });
      expect(view.log).toEqual([
        `saved:${JSON.stringify({ clis: CLIS, features: ["running", "mcp"] })}`,
        "busy.end",
        "untrack",
        "probe.leave:mcp",
        "probe.enter:mcp",
      ]);
      expect(view.busy().isBusy()).toBe(false);
      expect(view.reloads).toHaveLength(0);
    });

    it("starts no read when the user has left the page while the write ran", async () => {
      const view = draw({ screen: "mcp" });
      view.saves().turnOn("mcp");
      view.world.screen = "home";
      view.log.length = 0;
      view.writes[0]?.resolve();
      await vi.waitFor(() => { expect(view.log).toContain("untrack"); });
      await settleLoop();
      expect(view.log).toEqual([`saved:${JSON.stringify({ clis: CLIS, features: ["running", "mcp"] })}`, "busy.end", "untrack"]);
    });
  });

  it("when the write fails: shows its fixed text on the prompt only, frees the shell, clears what quit waits for, and saves nothing", async () => {
    const view = draw({ screen: "skills" });
    view.saves().turnOn("skills");
    view.log.length = 0;
    view.writes[0]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`prompt:${FAILED}`); });
    expect(view.log).toEqual(["busy.end", "untrack"]);
    expect(view.lastFrame()).toContain("setup:-");
    expect(view.busy().isBusy()).toBe(false);
    expect(view.tracked.current).toBeUndefined();
    expect(view.world.saved).toEqual(SAVED);
  });

  it("a new turn-on clears the failure text of the last one, and the app's `goTo` can clear it when the user leaves", async () => {
    const view = draw();
    view.saves().turnOn("mcp");
    view.writes[0]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`prompt:${FAILED}`); });
    view.saves().turnOn("mcp");
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("prompt:-"); });
    view.writes[1]?.reject();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain(`prompt:${FAILED}`); });
    view.saves().clearPromptNotice();
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("prompt:-"); });
  });

  describe("quitting during the write", () => {
    it("a write that succeeds changes nothing and the shell stays busy", async () => {
      const view = draw({ screen: "mcp" });
      view.saves().turnOn("mcp");
      view.log.length = 0;
      view.world.quitting.current = true;
      view.writes[0]?.resolve();
      await view.tracked.current;
      await settleLoop();
      expect(view.log).toEqual([]);
      expect(view.busy().isBusy()).toBe(true);
      expect(view.world.saved).toEqual(SAVED);
    });

    it("a write that fails still frees the shell and clears what quit waits for", async () => {
      const view = draw({ screen: "mcp" });
      view.saves().turnOn("mcp");
      view.log.length = 0;
      view.world.quitting.current = true;
      view.writes[0]?.reject();
      await view.tracked.current;
      expect(view.log).toEqual(["busy.end", "untrack"]);
      expect(view.busy().isBusy()).toBe(false);
    });
  });
});
