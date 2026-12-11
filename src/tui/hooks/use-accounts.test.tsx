import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { AccountResult } from "../../inventory/account/account-read.js";
import type { AccountsRead } from "../../inventory/account/accounts-read.js";
import { fakeAccounts } from "../../../test/home-app-fixtures.js";
import { settleLoop } from "../../../test/tui-fixtures.js";
import { useAccounts } from "./use-accounts.js";

afterEach(() => { cleanup(); });

const CLAUDE: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "claude", email: "name@example.com", plan: "max" } };
const CODEX: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "chatgpt", email: "other@example.com", plan: "plus" } };
const FAILED: AccountResult = { state: "read", outcome: "failed" };
const NOW = new Date("2026-12-11T09:30:00.000Z");

type Store = ReturnType<typeof useAccounts>;

/** The hook in a component. `shown` is what its last render held: the results, their times, and the CLIs still being read. */
function draw(read: AccountsRead, now: () => Date = () => NOW) {
  const api: { current?: Store } = {};
  function Host() {
    const store = useAccounts(read, now);
    api.current = store;
    return <Text>{store.reading.size}</Text>;
  }
  const view = render(<Host />);
  const store = (): Store => { if (!api.current) throw new Error("not drawn"); return api.current; };
  const shown = () => ({ accounts: store().accounts, readAt: store().readAt, failedAt: store().failedAt, reading: [...store().reading] });
  return { ...view, store, shown };
}

describe("useAccounts, the account store of the run", () => {
  it("shows each CLI as soon as it is in, with its time, while the next is still read, and ends `reading` when the read ends", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll(["claude-code", "codex"]);
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    expect(fake.runs[0]?.only).toBeUndefined();
    await vi.waitFor(() => { expect(view.shown().reading).toEqual(["claude-code", "codex"]); });
    fake.answer(0, "claude-code", CLAUDE);
    await vi.waitFor(() => { expect(view.shown().accounts["claude-code"]).toEqual(CLAUDE); });
    expect(view.shown().reading).toEqual(["codex"]);
    expect(view.shown().readAt).toEqual({ "claude-code": NOW.toISOString() });
    fake.answer(0, "codex", CODEX);
    fake.end(0);
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    expect(view.shown().accounts).toEqual({ "claude-code": CLAUDE, codex: CODEX });
    expect(view.store().isReading()).toBe(false);
  });

  it("ignores a request while a read runs, so never two reads at once, and takes the next one after it", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll(["claude-code", "codex"]);
    expect(view.store().isReading()).toBe(true); // A getter: a key in the same tick sees the read.
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    view.store().readOne("codex");
    view.store().readAll(["claude-code"]);
    await settleLoop();
    expect(fake.read).toHaveBeenCalledOnce();
    expect(fake.runs[0]?.signal.aborted).toBe(false); // The read in flight goes on.
    fake.answer(0, "claude-code", CLAUDE);
    fake.answer(0, "codex", CODEX);
    fake.end(0);
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    await settleLoop();
    expect(fake.read).toHaveBeenCalledOnce();
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledTimes(2); });
    expect(fake.runs[1]?.only).toBe("codex");
  });

  it("keeps a CLI's value while it is read again, keeps it with its time when the refresh fails (noting only when), and clears the note on the next good read", async () => {
    const fake = fakeAccounts();
    const times = ["2026-12-11T09:00:00.000Z", "2026-12-11T09:10:00.000Z", "2026-12-11T09:20:00.000Z"];
    let tick = 0;
    const view = draw(fake.read, () => new Date(times[Math.min(tick, times.length - 1)] ?? ""));
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    fake.answerOnly(0, CODEX);
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    expect(view.shown().readAt).toEqual({ codex: times[0] });
    tick = 1;
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(view.shown().reading).toEqual(["codex"]); });
    expect(view.shown().accounts.codex).toEqual(CODEX);
    fake.answerOnly(1, FAILED);
    await vi.waitFor(() => { expect(view.shown().failedAt).toEqual({ codex: times[1] }); });
    expect(view.shown().accounts.codex).toEqual(CODEX);
    expect(view.shown().readAt).toEqual({ codex: times[0] });
    tick = 2;
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledTimes(3); });
    fake.answerOnly(2, CODEX);
    await vi.waitFor(() => { expect(view.shown().failedAt).toEqual({}); });
    expect(view.shown().readAt).toEqual({ codex: times[2] });
  });

  it("stores a failure as it is when no account was read before it, with its time and no note", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    fake.answerOnly(0, FAILED);
    await vi.waitFor(() => { expect(view.shown().accounts.codex).toEqual(FAILED); });
    expect(view.shown().readAt).toEqual({ codex: NOW.toISOString() });
    expect(view.shown().failedAt).toEqual({});
  });

  it("keeps a `not-checked` result without a time: the setup refused that CLI when it was read", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll(["codex"]);
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    fake.answer(0, "codex", { state: "not-checked" });
    fake.end(0);
    await vi.waitFor(() => { expect(view.shown().accounts.codex).toEqual({ state: "not-checked" }); });
    expect(view.shown().readAt).toEqual({});
  });

  it("makes every CLI it still had to report `failed` when the read itself rejects (it never should)", async () => {
    const read = vi.fn<AccountsRead>(async (_signal, onResult) => { onResult("claude-code", CLAUDE); throw new Error("the test failed this read"); });
    const view = draw(read);
    view.store().readAll(["claude-code", "codex"]);
    await vi.waitFor(() => { expect(view.shown().accounts).toEqual({ "claude-code": CLAUDE, codex: FAILED }); });
    expect(view.shown().reading).toEqual([]);
  });

  it("aborts only an overview's own read of that CLI on `abortOne`, never a read of every CLI, and keeps what it holds", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll(["claude-code", "codex"]);
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    fake.answer(0, "claude-code", CLAUDE);
    view.store().abortOne("codex");
    expect(fake.runs[0]?.signal.aborted).toBe(false);
    fake.answer(0, "codex", CODEX);
    fake.end(0);
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    view.store().readOne("codex");
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledTimes(2); });
    view.store().abortOne("claude-code");
    expect(fake.runs[1]?.signal.aborted).toBe(false);
    view.store().abortOne("codex");
    expect(fake.runs[1]?.signal.aborted).toBe(true);
    expect(view.store().isReading()).toBe(false);
    await vi.waitFor(() => { expect(view.shown().reading).toEqual([]); });
    expect(view.shown().accounts).toEqual({ "claude-code": CLAUDE, codex: CODEX });
  });

  it("stops the read and resolves `stop` only once it has ended (its child gone), and drops an answer that comes after", async () => {
    const fake = fakeAccounts({ holdOnAbort: true });
    const view = draw(fake.read);
    view.store().readAll(["claude-code", "codex"]);
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    let stopped = false;
    const stopping = view.store().stop().then(() => { stopped = true; });
    expect(fake.runs[0]?.signal.aborted).toBe(true);
    expect(view.store().isReading()).toBe(false);
    await settleLoop();
    expect(stopped).toBe(false);
    fake.answer(0, "claude-code", CLAUDE);
    fake.end(0);
    await stopping;
    await settleLoop();
    expect(view.shown().accounts).toEqual({});
  });

  it("aborts the read when it unmounts", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll(["claude-code"]);
    await vi.waitFor(() => { expect(fake.read).toHaveBeenCalledOnce(); });
    view.unmount();
    expect(fake.runs[0]?.signal.aborted).toBe(true);
  });

  it("starts nothing without a read or with no CLI to read", async () => {
    const fake = fakeAccounts();
    const view = draw(fake.read);
    view.store().readAll([]);
    await settleLoop();
    expect(fake.read).not.toHaveBeenCalled();
    expect(view.store().isReading()).toBe(false);
  });
});
