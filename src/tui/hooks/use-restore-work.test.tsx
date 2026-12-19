import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { settleLoop } from "../../../test/tui-fixtures.js";
import { BUSY, useBusy } from "./use-busy.js";
import { useRestoreWork } from "./use-restore-work.js";

afterEach(() => { cleanup(); });

type Work = ReturnType<typeof useRestoreWork>;
type Busy = ReturnType<typeof useBusy>;

/** The hook over the shell's busy state, drawing the busy kind. `quit()` sets the quit flag as `App` does. */
function draw() {
  const api: { work?: Work; busy?: Busy; quit?: () => void } = {};
  function Host() {
    const busy = useBusy(undefined);
    const quitting = useRef(false);
    const work = useRestoreWork({ busy, quitting });
    api.work = work;
    api.busy = busy;
    api.quit = () => { quitting.current = true; };
    return <Text>{busy.kind ?? "free"}</Text>;
  }
  const view = render(<Host />);
  const got = <T,>(value: T | undefined): T => { if (value === undefined) throw new Error("not drawn"); return value; };
  return { ...view, work: () => got(api.work), busy: () => got(api.busy), quit: () => { got(api.quit)(); } };
}

/** A pass the test ends: it resolves with `value`, or with `aborted` once its signal is aborted (as the scan and the restore do). */
function pass<T>(aborted: T) {
  let end: (value: T) => void = () => undefined;
  let signal: AbortSignal | undefined;
  const work = vi.fn((given: AbortSignal) => new Promise<T>((resolve) => {
    signal = given;
    end = resolve;
    given.addEventListener("abort", () => { resolve(aborted); }, { once: true });
  }));
  return { work, end: (value: T) => { end(value); }, signal: () => signal };
}

describe("useRestoreWork", () => {
  it("runs a pass busy with its own kind from the same tick, gives back what it returned, and frees the shell after", async () => {
    const view = draw();
    const scan = pass("stopped");
    const result = view.work().run("scanning", scan.work);
    expect(view.busy().isBusy()).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("scanning"); });
    expect(BUSY.scanning.cancellable).toBe(true);
    scan.end("listed");
    await expect(result).resolves.toBe("listed");
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("free"); });
    expect(view.busy().isBusy()).toBe(false);
  });

  it("starts nothing while the shell is busy: a second pass in the same tick, or beside a sync, answers undefined", async () => {
    const view = draw();
    const first = pass("stopped");
    const second = pass("stopped");
    void view.work().run("restoring", first.work);
    await expect(view.work().run("restoring", second.work)).resolves.toBeUndefined();
    expect(second.work).not.toHaveBeenCalled();
    first.end("done");
    await vi.waitFor(() => { expect(view.busy().isBusy()).toBe(false); });
    view.busy().begin("syncing");
    await expect(view.work().run("scanning", second.work)).resolves.toBeUndefined();
    expect(second.work).not.toHaveBeenCalled();
  });

  it("aborts the pass on cancel and keeps the shell busy until the pass has ended, then gives back what it returned (the summary of a stop)", async () => {
    const view = draw();
    const restore = pass("interrupted with summary");
    const result = view.work().run("restoring", restore.work);
    view.work().cancel();
    expect(restore.signal()?.aborted).toBe(true);
    await expect(result).resolves.toBe("interrupted with summary");
    await vi.waitFor(() => { expect(view.busy().isBusy()).toBe(false); });
  });

  it("does nothing on cancel or stop when no pass runs", async () => {
    const view = draw();
    view.work().cancel();
    await expect(view.work().stop()).resolves.toBeUndefined();
    expect(view.busy().isBusy()).toBe(false);
  });

  it("aborts on stop and resolves only once the pass has ended; after a quit the result is dropped and the shell stays held", async () => {
    const view = draw();
    let end: () => void = () => undefined;
    let signal: AbortSignal | undefined;
    // A pass that, once aborted, still takes a moment to remove its temporary file: it ends when the test says so.
    const slow = (given: AbortSignal) => new Promise<string>((resolve) => { signal = given; end = () => { resolve("interrupted"); }; });
    const result = view.work().run("restoring", slow);
    view.quit();
    let stopped = false;
    void view.work().stop().then(() => { stopped = true; });
    expect(signal?.aborted).toBe(true);
    await settleLoop();
    expect(stopped).toBe(false); // Positive marker below: it resolves once the pass ends.
    end();
    await vi.waitFor(() => { expect(stopped).toBe(true); });
    await expect(result).resolves.toBeUndefined();
    expect(view.busy().isBusy()).toBe(true);
  });

  it("aborts the pass when it unmounts", async () => {
    const view = draw();
    const scan = pass("stopped");
    void view.work().run("scanning", scan.work);
    await vi.waitFor(() => { expect(scan.signal()).toBeDefined(); });
    view.unmount();
    expect(scan.signal()?.aborted).toBe(true);
  });
});
