import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "ink-testing-library";
import { ARROW_DOWN, ARROW_UP, BACKSPACE, ENTER, ESCAPE, entry, press } from "../../../../test/tui-fixtures.js";
import { LIST_KEYS, FILTER_KEYS, SEARCH_KEYS, draw, namedSessions } from "../../../../test/session-list-fixtures.js";

afterEach(() => { cleanup(); });

describe("SessionList search", () => {
  it("filters rows while typing after /", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "l", "o", "g");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/log_");
      expect(view.frame()).toContain("Fix login");
      expect(view.frame()).toContain("Login page");
      expect(view.frame()).not.toContain("Write docs");
      expect(view.frame()).toContain("1/2 ─╮");
    });
  });

  it("treats j, k, q, a, g, G, r, and / as text while searching", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "j", "k", "q", "a", "g", "G", "r", "/");
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/jkqagGr/_");
      expect(view.onReload).not.toHaveBeenCalled();
      expect(view.frame()).not.toContain("archived shown");
    });
  });

  it("takes a key that arrives in the same tick as / as text, and one that arrives in the same tick as Enter as a list key", async () => {
    const view = draw({ entries: namedSessions() });
    // One ordered write each: the list has not drawn the search mode (or the end of it) when the next key comes.
    for (const key of ["/", "a", "q"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain("/aq_"); });
    expect(view.frame()).not.toContain("archived shown");
    for (const key of [ENTER, "a"]) view.stdin.write(key);
    await vi.waitFor(() => { expect(view.frame()).toContain("archived shown"); });
    expect(view.frame()).toContain("search: aq");
  });

  it("still moves with the arrows while searching", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "l", "o", "g", "i", "n", ARROW_DOWN);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Login page");
    });
    await press(view.stdin, ARROW_UP);
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Fix login");
    });
  });

  it("edits the search with Backspace", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "d", "o", "x", BACKSPACE);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("/do_");
      expect(view.frame()).toContain("Write docs");
    });
  });

  it("leaves search on Enter, keeps the filter, and gives the letter keys back", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "l", "o", "g", ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("search: log");
      expect(view.frame()).not.toContain("Write docs");
      expect(view.onOpen).not.toHaveBeenCalled();
    });
    await press(view.stdin, "j");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Login page");
    });
    await press(view.stdin, "r");
    await vi.waitFor(() => {
      expect(view.onReload).toHaveBeenCalledOnce();
    });
  });

  it("clears the search on Escape", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "d", "o", "c", ESCAPE);
    await vi.waitFor(() => {
      expect(view.frame()).not.toContain("/doc");
      expect(view.frame()).toContain("Fix login");
      expect(view.frame()).toContain("1/4 ─╮");
      expect(view.frame()).toContain(LIST_KEYS);
    });
  });

  it("clears a kept filter with Escape outside search mode", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "/", "d", "o", "c", ENTER);
    await vi.waitFor(() => {
      expect(view.frame()).toContain(FILTER_KEYS);
    });
    await press(view.stdin, ESCAPE);
    await vi.waitFor(() => {
      expect(view.frame()).toContain("1/4 ─╮");
    });
  });

  it("puts the selection back on the first row when the search text changes", async () => {
    const view = draw({ entries: namedSessions() });
    await press(view.stdin, "G", "/", "i");
    await vi.waitFor(() => {
      expect(view.selected()).toContain("Fix login");
    });
  });

  it.each([["claude", "Alpha"], ["Codex", "Beta"]])(
    "finds sessions by the stored provider name, which the agent label is part of: %s",
    async (query, expected) => {
      const view = draw({ entries: [entry({ title: "Alpha" }), entry({ title: "Beta", provider: "codex" })] });
      await press(view.stdin, "/", ...query);
      await vi.waitFor(() => {
        expect(view.frame()).toContain(`/${query}_`);
        expect(view.frame()).toContain(expected);
        expect(view.frame()).not.toContain(expected === "Alpha" ? "Beta" : "Alpha");
      });
    },
  );

  it("cuts a search longer than the line from the start, so its end and the cursor stay visible", async () => {
    const view = draw({ entries: namedSessions(), width: 12 });
    await press(view.stdin, "/", "abcdefghijklmno");
    await vi.waitFor(() => { expect(view.lines().at(-2)).toBe("/…ghijklmno_"); });
  });

  it("shows the keys that work in search mode", async () => {
    const view = draw();
    await press(view.stdin, "/");
    await vi.waitFor(() => {
      expect(view.lines().at(-1)).toBe(SEARCH_KEYS);
      expect(view.frame()).not.toContain("q quit");
    });
  });
});
