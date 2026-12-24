import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import { BUSY, useBusy } from "./use-busy.js";
import type { BusyKind } from "./use-busy.js";

afterEach(() => { cleanup(); });

type Busy = ReturnType<typeof useBusy>;

/** The hook in a component that draws what the shell would draw: the kind, the text, and whether Escape cancels. */
function draw(initial: BusyKind | undefined) {
  const api: { current?: Busy } = {};
  function Host() {
    const busy = useBusy(initial);
    api.current = busy;
    return <Text>{`${busy.kind ?? "free"}|${busy.text ?? "-"}|${busy.cancellable ? "cancel" : "no-cancel"}`}</Text>;
  }
  const view = render(<Host />);
  const busy = (): Busy => { if (!api.current) throw new Error("not drawn"); return api.current; };
  return { ...view, busy };
}

describe("useBusy, the shell's one busy state", () => {
  it("starts free, or busy from the first draw with the initial kind", async () => {
    const free = draw(undefined);
    await vi.waitFor(() => { expect(free.lastFrame()).toBe("free|-|no-cancel"); });
    expect(free.busy().isBusy()).toBe(false);
    cleanup();
    const syncing = draw("syncing");
    expect(syncing.busy().isBusy()).toBe(true); // Right after the first render, before any effect: a key that arrives this early is refused.
    await vi.waitFor(() => { expect(syncing.lastFrame()).toBe(`syncing|${BUSY.syncing.text}|no-cancel`); });
    expect(syncing.busy().begin("opening")).toBe(false);
  });

  it("takes the shell in the same tick: the guard holds before any render, and a second begin in that tick is refused and changes nothing", async () => {
    const view = draw(undefined);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("free|-|no-cancel"); });
    const busy = view.busy();
    expect(busy.begin("opening")).toBe(true);
    expect(busy.isBusy()).toBe(true); // A getter: the same closure, no render yet.
    expect(busy.begin("saving")).toBe(false);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`opening|${BUSY.opening.text}|no-cancel`); });
  });

  it("ends: free at once for the guard, and drawn free with the next render; then it can be taken again", async () => {
    const view = draw("saving");
    const busy = view.busy();
    busy.end();
    expect(busy.isBusy()).toBe(false);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("free|-|no-cancel"); });
    expect(view.busy().begin("syncing")).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`syncing|${BUSY.syncing.text}|no-cancel`); });
  });

  it("changes the kind of work that holds the shell (a save, then its sync) and keeps the guard", async () => {
    const view = draw(undefined);
    expect(view.busy().begin("saving")).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`saving|${BUSY.saving.text}|no-cancel`); });
    view.busy().change("syncing");
    expect(view.busy().isBusy()).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`syncing|${BUSY.syncing.text}|no-cancel`); });
    expect(view.busy().begin("opening")).toBe(false);
  });

  it("hides the busy state while the guard still holds, until release ends the guard too (Escape during a decision)", async () => {
    const view = draw("looking");
    view.busy().hide();
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("free|-|no-cancel"); });
    expect(view.busy().isBusy()).toBe(true); // Drawn free, but a key in this window is still refused.
    expect(view.busy().begin("opening")).toBe(false);
    view.busy().release();
    expect(view.busy().isBusy()).toBe(false);
    expect(view.busy().begin("opening")).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`opening|${BUSY.opening.text}|no-cancel`); });
  });

  it("draws each kind with its own text, and only the decision on a running session and the passes of a restore as cancellable", async () => {
    const cancellable: Record<BusyKind, boolean> = { syncing: false, opening: false, saving: false, looking: true, scanning: true, searching: true, restoring: true, writing: true };
    for (const kind of Object.keys(cancellable) as BusyKind[]) {
      const view = draw(kind);
      await vi.waitFor(() => { expect(view.lastFrame(), kind).toBe(`${kind}|${BUSY[kind].text}|${cancellable[kind] ? "cancel" : "no-cancel"}`); });
      expect(view.busy().cancellable, kind).toBe(cancellable[kind]);
      cleanup();
    }
  });
});
