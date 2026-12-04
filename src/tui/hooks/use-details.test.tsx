import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import type { Key } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { DetailsItem } from "../components/description.js";
import { detailsKey, useDetails } from "./use-details.js";
import type { Details, DetailsInput } from "./use-details.js";

afterEach(() => { cleanup(); });

const key = (set: Partial<Key> = {}): Key => ({
  upArrow: false, downArrow: false, leftArrow: false, rightArrow: false, pageDown: false, pageUp: false, home: false, end: false,
  return: false, escape: false, ctrl: false, shift: false, tab: false, backspace: false, delete: false, meta: false,
  super: false, hyper: false, capsLock: false, numLock: false, ...set,
});
const item = (lines: number): DetailsItem => ({ label: "Item", texts: { short: "short", details: Array.from({ length: lines }, (_, index) => `line ${String(index)}`) } });
// 24 rows keeping the hint line and 4 option rows leave a popup of 19 rows: 17 lines of text, so 40 lines scroll to 23.
const AT: DetailsInput = { item: item(40), height: 24, keep: 4 };
const TEXT_ROWS = 17;
const MAX = 23;
const OPEN = { open: true, scroll: 0 };
const CLOSED = { open: false, scroll: 0 };

describe("detailsKey", () => {
  it("opens at the top on ? for an item with texts, and ignores ? for none, and every other key, while closed", () => {
    expect(detailsKey(CLOSED, "?", key(), AT)).toEqual(OPEN);
    expect(detailsKey(CLOSED, "?", key(), { ...AT, item: undefined })).toBeUndefined();
    for (const [input, set] of [["j", {}], ["k", {}], ["q", {}], ["1", {}], ["", { escape: true }], ["", { return: true }], ["", { pageDown: true }], ["", { downArrow: true }]] as const) {
      expect(detailsKey(CLOSED, input, key(set), AT), `${input} ${JSON.stringify(set)}`).toBeUndefined();
    }
  });

  it("closes on ? and on Escape, from any scroll", () => {
    expect(detailsKey({ open: true, scroll: 9 }, "?", key(), AT)).toEqual(CLOSED);
    expect(detailsKey({ open: true, scroll: 9 }, "", key({ escape: true }), AT)).toEqual(CLOSED);
  });

  it("takes every other key while open and changes nothing for the ones that do not scroll", () => {
    const state = { open: true, scroll: 5 };
    for (const [input, set] of [["q", {}], ["1", {}], ["r", {}], [" ", {}], ["", { return: true }], ["", { tab: true }], ["", { leftArrow: true }]] as const) {
      expect(detailsKey(state, input, key(set), AT), `${input} ${JSON.stringify(set)}`).toBe(state);
    }
  });

  it("scrolls a line on the arrows and j k, and a page of text rows on the page keys", () => {
    const at = (scroll: number) => ({ open: true, scroll });
    expect(detailsKey(at(5), "j", key(), AT)).toEqual(at(6));
    expect(detailsKey(at(5), "", key({ downArrow: true }), AT)).toEqual(at(6));
    expect(detailsKey(at(5), "k", key(), AT)).toEqual(at(4));
    expect(detailsKey(at(5), "", key({ upArrow: true }), AT)).toEqual(at(4));
    expect(detailsKey(at(1), "", key({ pageDown: true }), AT)).toEqual(at(1 + TEXT_ROWS));
    expect(detailsKey(at(20), "", key({ pageUp: true }), AT)).toEqual(at(20 - TEXT_ROWS));
  });

  it("keeps the scroll between the top and the last first-line that still fills the popup, and at the top for a text that fits", () => {
    const at = (scroll: number) => ({ open: true, scroll });
    expect(detailsKey(at(0), "k", key(), AT)).toEqual(at(0));
    expect(detailsKey(at(MAX - 1), "", key({ pageDown: true }), AT)).toEqual(at(MAX));
    expect(detailsKey(at(MAX), "j", key(), AT)).toEqual(at(MAX));
    expect(detailsKey(at(3), "", key({ pageUp: true }), AT)).toEqual(at(0));
    expect(detailsKey(at(0), "j", key(), { ...AT, item: item(3) })).toEqual(at(0));
  });
});

function draw(input: DetailsInput & { now?: () => DetailsItem | undefined }) {
  const seen: { current?: Details } = {};
  function Probe() {
    const details = useDetails(input);
    useEffect(() => { seen.current = details; });
    return <Text>{details.geometry?.mode ?? "closed"} scroll {details.scroll} popup {details.popupRows} bar {details.bar}</Text>;
  }
  const view = render(<Probe />);
  const details = (): Details => { if (!seen.current) throw new Error("not rendered"); return seen.current; };
  return { view, details };
}

describe("useDetails", () => {
  it("opens a popup on ? that takes the description bar's rows, and gives them back on Escape", async () => {
    const { view, details } = draw(AT);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("closed scroll 0 popup 0 bar 1"); });
    expect(details().key("?", key())).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("popup scroll 0 popup 19 bar 0"); });
    expect(details().key("j", key())).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("popup scroll 1 popup 19 bar 0"); });
    expect(details().key("", key({ escape: true }))).toBe(true);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("closed scroll 0 popup 0 bar 1"); });
  });

  it("says full for a height too small for a popup, and keeps no bar rows for an item with no texts", async () => {
    const small = draw({ ...AT, height: 6 });
    await vi.waitFor(() => { expect(small.view.lastFrame()).toContain("closed"); });
    small.details().key("?", key());
    await vi.waitFor(() => { expect(small.view.lastFrame()).toBe("full scroll 0 popup 0 bar 1"); });
    const none = draw({ ...AT, item: undefined });
    await vi.waitFor(() => { expect(none.view.lastFrame()).toBe("closed scroll 0 popup 0 bar 0"); });
    expect(none.details().key("?", key())).toBe(false);
  });

  it("reads the open state as the last key left it, so a key in the same tick as the ? or the Escape is routed in order, whatever this render drew", async () => {
    const { view, details } = draw(AT);
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("closed"); });
    const stale = details(); // What a key handler holds: the closure of the render before any of these keys.
    expect(stale.key("?", key())).toBe(true);
    expect(stale.key("1", key())).toBe(true); // Open: the digit is the details', not the screen's.
    expect(stale.key("", key({ escape: true }))).toBe(true);
    expect(stale.key("", key({ escape: true }))).toBe(false); // Closed again: this Escape is the screen's.
    expect(stale.key("1", key())).toBe(false);
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("closed scroll 0 popup 0 bar 1"); });
  });

  it("scrolls by the focused item as `now` gives it when a key comes before the render that shows the new focus", async () => {
    const { view, details } = draw({ ...AT, item: item(2), now: () => item(40) });
    await vi.waitFor(() => { expect(view.lastFrame()).toContain("closed"); });
    details().key("?", key());
    details().key("", key({ pageDown: true }));
    await vi.waitFor(() => { expect(view.lastFrame()).toBe(`popup scroll ${String(TEXT_ROWS)} popup 4 bar 0`); }); // The render item has 2 lines (a popup of 4 rows) and could not have scrolled a page.
  });
});
