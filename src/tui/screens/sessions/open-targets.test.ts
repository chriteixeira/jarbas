import { describe, expect, it } from "vitest";
import type { ItermAvailability } from "../../../launch/iterm.js";
import type { TmuxAvailability } from "../../../launch/tmux.js";
import { terminalsFor } from "../../../../test/terminal-fixtures.js";
import { JUMP_LABEL, NEW_TAB_SHORTCUT, QUIT_SHORTCUT, newTabOrder, newTabTarget, openTargets as targetsOf, withJump } from "./open-targets.js";
import type { OpenTarget } from "./open-targets.js";

const READY: TmuxAvailability = { available: true, tmuxPath: "/opt/jarbas-test/bin/tmux", pane: "%7" };
const OUTSIDE: TmuxAvailability = { available: false, reason: "not inside tmux" };
const MISSING: TmuxAvailability = { available: false, reason: "tmux not found" };
const ITERM: ItermAvailability = { available: true };
const NO_ITERM: ItermAvailability = { available: false, reason: "not in iTerm2" };

const TMUX_CASES = [READY, OUTSIDE, MISSING];
const ALL_CASES: [TmuxAvailability, ItermAvailability][] = TMUX_CASES.flatMap((tmux) => [[tmux, ITERM], [tmux, NO_ITERM]] as [TmuxAvailability, ItermAvailability][]);

/** The menu rows over the built-in terminals with these availabilities. */
const openTargets = (tmux: TmuxAvailability, iterm: ItermAvailability): OpenTarget[] => targetsOf(terminalsFor(tmux, iterm));
/** Shift+Enter's order over the built-in terminals: a tmux window, then an iTerm2 tab. */
const NEW_TAB_ORDER = newTabOrder(terminalsFor(READY, ITERM));

describe("openTargets", () => {
  it("lists the six ways of opening in menu order, all available inside tmux in iTerm2, with the direct keys on their rows", () => {
    expect(openTargets(READY, ITERM)).toEqual([
      { id: "here", label: "Here, return to Jarbas after", available: true },
      { id: "here-quit", label: "Here, quit Jarbas after", available: true, shortcut: "ctrl+enter" },
      { id: "tmux-window", label: "New tmux window", available: true, shortcut: "shift+enter" },
      { id: "tmux-split", label: "New tmux split", available: true },
      { id: "iterm-tab", label: "New iTerm2 tab", available: true },
      { id: "iterm-window", label: "New iTerm2 window", available: true },
    ]);
  });

  it("keeps the tmux and iTerm2 targets in the list, unavailable with their fixed reasons, outside both", () => {
    expect(openTargets(OUTSIDE, NO_ITERM)).toEqual([
      { id: "here", label: "Here, return to Jarbas after", available: true },
      { id: "here-quit", label: "Here, quit Jarbas after", available: true, shortcut: "ctrl+enter" },
      { id: "tmux-window", label: "New tmux window", available: false, reasonUnavailable: "not inside tmux" },
      { id: "tmux-split", label: "New tmux split", available: false, reasonUnavailable: "not inside tmux" },
      { id: "iterm-tab", label: "New iTerm2 tab", available: false, reasonUnavailable: "not in iTerm2" },
      { id: "iterm-window", label: "New iTerm2 window", available: false, reasonUnavailable: "not in iTerm2" },
    ]);
  });

  it("puts shift+enter on the iTerm2 tab when tmux is not available", () => {
    const targets = openTargets(OUTSIDE, ITERM);
    expect(targets.filter((target) => target.shortcut === NEW_TAB_SHORTCUT).map((target) => target.id)).toEqual(["iterm-tab"]);
    expect(targets.find((target) => target.id === "iterm-tab")).toEqual({ id: "iterm-tab", label: "New iTerm2 tab", available: true, shortcut: "shift+enter" });
  });

  it("shows the reason when tmux is not found", () => {
    const targets = openTargets(MISSING, NO_ITERM);
    expect(targets.slice(2, 4).map((target) => [target.id, target.available, target.reasonUnavailable])).toEqual([
      ["tmux-window", false, "tmux not found"],
      ["tmux-split", false, "tmux not found"],
    ]);
  });

  it("never lets the tmux path or the pane into a target", () => {
    expect(JSON.stringify(openTargets(READY, ITERM))).not.toMatch(/jarbas-test|%7/);
  });

  it.each(ALL_CASES)("gives every target a distinct id and a fixed, printable label (%j, %j)", (tmux, iterm) => {
    const targets = openTargets(tmux, iterm);
    expect(new Set(targets.map((target) => target.id)).size).toBe(targets.length);
    for (const target of targets) expect(target.label).toMatch(/^[\x20-\x7E]+$/);
  });

  it.each(ALL_CASES)("gives a reason only to a target that is unavailable (%j, %j)", (tmux, iterm) => {
    for (const target of openTargets(tmux, iterm)) {
      if (target.available) expect(target.reasonUnavailable).toBeUndefined();
      else expect(target.reasonUnavailable).toBeTruthy();
    }
  });

  it.each(ALL_CASES)("puts ctrl+enter on exactly the quit row, and shift+enter on at most one available row, the one newTabTarget picks (%j, %j)", (tmux, iterm) => {
    const targets = openTargets(tmux, iterm);
    expect(targets.filter((target) => target.shortcut === QUIT_SHORTCUT).map((target) => target.id)).toEqual(["here-quit"]);
    const shifted = targets.filter((target) => target.shortcut === NEW_TAB_SHORTCUT);
    expect(shifted.length).toBeLessThanOrEqual(1);
    expect(shifted[0]).toBe(newTabTarget(targets, NEW_TAB_ORDER));
    for (const target of shifted) expect(target.available).toBe(true);
  });

  it("returns a new list each time, so a caller cannot change what the next one sees", () => {
    const first = openTargets(READY, ITERM);
    first.pop();
    expect(openTargets(READY, ITERM)).toHaveLength(6);
  });
});

describe("newTabTarget", () => {
  const target = (id: OpenTarget["id"], available: boolean): OpenTarget => ({ id, label: id, available });

  it.each<[string, OpenTarget[], OpenTarget["id"] | undefined]>([
    ["tmux window first when both are available", [target("tmux-window", true), target("iterm-tab", true)], "tmux-window"],
    ["the iTerm2 tab when the tmux window is unavailable", [target("tmux-window", false), target("iterm-tab", true)], "iterm-tab"],
    ["the tmux window when the iTerm2 tab is unavailable", [target("tmux-window", true), target("iterm-tab", false)], "tmux-window"],
    ["nothing when neither is available", [target("tmux-window", false), target("iterm-tab", false)], undefined],
    ["nothing when neither is listed", [target("here", true), target("tmux-split", true), target("iterm-window", true)], undefined],
    ["the order of the list does not matter", [target("iterm-tab", true), target("tmux-window", true)], "tmux-window"],
  ])("picks %s", (_name, targets, expected) => {
    expect(newTabTarget(targets, NEW_TAB_ORDER)?.id).toBe(expected);
  });
});

describe("newTabOrder", () => {
  it("takes each terminal's new tab in the order of the list, and skips a terminal without one", () => {
    expect(NEW_TAB_ORDER).toEqual(["tmux-window", "iterm-tab"]);
    const [tmux, iterm] = terminalsFor(READY, ITERM);
    if (!tmux || !iterm) throw new Error("two terminals expected");
    expect(newTabOrder([iterm, tmux])).toEqual(["iterm-tab", "tmux-window"]);
    expect(newTabOrder([{ ...tmux, newTab: undefined }, iterm])).toEqual(["iterm-tab"]);
  });
});

describe("withJump", () => {
  it("puts the jump row first, available and with the fixed label, and keeps the targets after it as they were", () => {
    const targets = openTargets(READY, ITERM);
    const items = withJump(targets);
    expect(items[0]).toEqual({ id: "jump", label: "Session already running. Jump to it", available: true });
    expect(JUMP_LABEL).toBe("Session already running. Jump to it");
    expect(items.slice(1)).toEqual(targets);
  });

  it("is pure: the targets it was given are not changed, and openTargets never has the jump row", () => {
    const targets = openTargets(OUTSIDE, NO_ITERM);
    const before = structuredClone(targets);
    withJump(targets);
    expect(targets).toEqual(before);
    expect(openTargets(OUTSIDE, NO_ITERM).some((target) => target.id === ("jump" as string))).toBe(false);
  });
});
