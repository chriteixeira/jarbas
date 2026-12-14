import type { CatalogEntry } from "../../catalog/catalog.js";
import type { Handoff, LaunchRequest, OpenSession, PrepareOpen } from "../../launch/open.js";
import type { Terminal, TerminalActionId } from "../../launch/terminal.js";
import type { useAccounts } from "./use-accounts.js";
import type { useBusy } from "./use-busy.js";
import type { useInventoryProbe } from "./use-inventory-probe.js";
import type { useRunning } from "./use-running.js";
import type { useUpdateCheck } from "./use-update-check.js";

/** Where a session opens: the same ids as `OpenTargetId` (`screens/sessions/open-targets.ts`), which a hook may not import. The app passes its own ids. */
type OpenId = "here" | "here-quit" | TerminalActionId;

interface OpenFlowArgs {
  /** The opens themselves (`TuiProps.open`, `prepare`, `terminals`): "Here" checks and opens in `open`; every other target is checked by `prepare` first. */
  targets: { open: OpenSession; prepare: PrepareOpen; terminals: readonly Pick<Terminal, "actions">[] };
  /** The terminal: Ink's `suspendTerminal` for a handoff, and the exit that leaves Jarbas with a checked command (the app wraps it as its `TuiResult`). */
  terminal: { suspend: Handoff; leave: (launch: LaunchRequest) => void };
  /**
   * What an open holds and stops: the shell's busy state, the version checks, the account read, the running read, the update check, and the quit flag
   * (set on quit, and here when Jarbas leaves with the command).
   */
  shell: {
    busy: Pick<ReturnType<typeof useBusy>, "begin" | "end">;
    probe: Pick<ReturnType<typeof useInventoryProbe>, "abortVersions" | "stop">;
    accounts: Pick<ReturnType<typeof useAccounts>, "abort" | "stop">;
    running: Pick<ReturnType<typeof useRunning>, "stop">;
    updates: Pick<ReturnType<typeof useUpdateCheck>, "abort">;
    quitting: { current: boolean };
  };
  /** Where an open's one line goes. */
  show: { setStatus: (text: string) => void };
  /** The read that follows a handoff (the app's own, as a sync uses it too): every CLI's account (Show usage limits). */
  reads: { readLimits: () => void };
}

/**
 * The one open flow, for every target (`openTarget`): "Here" hands the terminal to the native CLI and takes it back, "Here, quit Jarbas after" leaves
 * Jarbas with the checked command, and a terminal's action (tmux, iTerm2) opens it without handing the terminal over. The decision on a session
 * marked as running is the app's: it calls `openTarget` once it has decided to open.
 */
export function useOpenFlow({ targets, terminal, shell, show, reads }: OpenFlowArgs) {
  const { open, prepare, terminals } = targets;
  const { busy, probe, accounts, running, updates, quitting } = shell;
  const { setStatus } = show;

  const handoff: Handoff = async (run) => {
    if (quitting.current) throw new Error("Jarbas is quitting");
    updates.abort(); // Nothing may draw while the native CLI has the terminal.
    // No version check, running read, or account read may be alive when the terminal is handed over.
    await Promise.all([probe.stop(), running.stop(), accounts.stop()]);
    if (quitting.current) throw new Error("Jarbas is quitting");
    await terminal.suspend(run);
    reads.readLimits(); // The terminal is back: the session may have used up some of the limits.
  };

  /**
   * The one open flow, for every target. Busy guard first (`busy.begin` takes the shell in the same tick, so a second key that
   * arrives before a render opens nothing). "Here" checks and opens inside `open`; every other target runs the same checks
   * (`prepare`) and then its own last step (`launch`). A refusal is the status as it is. Nothing starts after a quit.
   * Leaving Jarbas keeps the shell busy: nothing may draw after `exit`.
   */
  async function openTarget(id: OpenId, entry: CatalogEntry): Promise<void> {
    // Defence in depth, not reachable from the app today: the list's `blocked`, the menu closing before `pick`, and `openNewTab` already cover it. Pinned by the hook's own test only.
    if (!busy.begin("opening")) return;
    // `prepare` and `open` start the provider's own programs (OpenCode's listing and existence check among them): no version check may run next to them.
    probe.abortVersions("unknown");
    accounts.abort();
    let leaving = false;
    try {
      if (id === "here") {
        setStatus(await open(entry, handoff));
      } else {
        const prepared = await prepare(entry);
        if ("refusal" in prepared) setStatus(prepared.refusal);
        else leaving = await launch(id, entry, prepared);
      }
    } finally {
      if (!leaving) busy.end();
    }
  }

  /** What each target does once its checks passed. True when Jarbas is leaving, so the shell stays busy. */
  async function launch(id: Exclude<OpenId, "here">, entry: CatalogEntry, prepared: LaunchRequest): Promise<boolean> {
    if (id === "here-quit") {
      // Leaves Ink with the command; the CLI starts it once the terminal is free.
      updates.abort();
      // No version check, running read, or account read may be alive when the terminal is handed over.
      await Promise.all([probe.stop(), running.stop(), accounts.stop()]);
      if (quitting.current) return false;
      // Nothing may draw after this: Ink unmounts at once and the CLI takes the terminal.
      quitting.current = true;
      terminal.leave(prepared);
      return true;
    }
    // A terminal's action keeps the terminal with Jarbas and the list on screen: no handoff, nothing to wait for but the other program.
    if (quitting.current) return false;
    const action = terminals.flatMap((listed) => listed.actions).find((candidate) => candidate.id === id);
    // Every row but the two here ones comes from an action of `terminals`, so this always finds one.
    if (action === undefined) return false;
    const { command } = prepared;
    setStatus(await action.open({ command, native: { cwd: command.cwd, provider: entry.provider, id: entry.nativeSessionId, cliPath: command.command } }));
    return false;
  }

  return { openTarget };
}
