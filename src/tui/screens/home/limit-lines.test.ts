import { describe, expect, it } from "vitest";
import type { AccountResult } from "../../../inventory/account/account-read.js";
import type { Account, UsageWindow } from "../../../providers/account.js";
import { homeLimit } from "../../lib/limits.js";
import type { HomeLimit, LimitSegment, LimitSource } from "../../lib/limits.js";
import { limitSegments, nameColumn } from "./limit-lines.js";

const NOW = new Date("2026-12-08T12:00:00.000Z");
const seconds = (iso: string): number => Date.parse(iso) / 1000;
const TODAY_1630 = seconds("2026-12-08T16:30:00.000Z");
const DEC_12 = seconds("2026-12-12T09:00:00.000Z");
const READ_AT = "2026-12-08T10:05:00.000Z";
const FAILED_AT = "2026-12-08T11:40:00.000Z";
/** The room of a limit line on the framed page at 80 columns: 76 inside the borders, less the two columns of the rows' mark. */
const FRAMED_80 = 74;

const subscription = (limits: UsageWindow[]): Account => ({ type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max", limits });
const read = (account: Account): AccountResult => ({ state: "read", outcome: "read", account });
const WINDOWS: UsageWindow[] = [
  { usedPercent: 42, windowDurationMins: 300, resetsAt: TODAY_1630 },
  { usedPercent: 17, windowDurationMins: 10080, resetsAt: DEC_12 },
  { usedPercent: 90, windowDurationMins: 10080, model: "opus" },
];
const source = (result: AccountResult | undefined, change: Partial<LimitSource> = {}): LimitSource => ({ provider: "claude-code", result, readAt: READ_AT, ...change });
const line = (limit: HomeLimit | undefined, width = FRAMED_80): string => (limit === undefined ? "" : limitSegments(limit, nameColumn([limit]), width).map((segment) => segment.text).join(""));

describe("homeLimit, one CLI's usage limit line on Home", () => {
  it("keeps the five-hour window and the weekly one of every model, in the CLI's order, with the overview's reset wording, and the time of the read", () => {
    const limit = homeLimit(source(read(subscription(WINDOWS))), NOW, "UTC");
    expect(limit).toEqual({
      provider: "claude-code", read: "10:05",
      windows: [{ label: "5h", percent: 42, level: "low", reset: "16:30" }, { label: "week", percent: 17, level: "low", reset: "12/12" }],
    });
    expect(line(limit)).toBe("Claude Code  5h 42% (resets 16:30) · week 17% (resets 12/12) · read 10:05");
  });

  it("never carries the email, the organisation, or the plan", () => {
    const limit = homeLimit(source(read(subscription(WINDOWS))), NOW, "UTC");
    expect(JSON.stringify(limit)).not.toMatch(/example\.com|Org name|max/);
    expect(line(limit, 200)).not.toMatch(/example\.com|Org name|max/);
  });

  it.each<[number, string]>([[79, "low"], [80, "high"], [94, "high"], [95, "critical"]])("gives %i%% the level %s", (percent, level) => {
    const limit = homeLimit(source(read(subscription([{ usedPercent: percent, windowDurationMins: 300 }]))), NOW, "UTC");
    expect(limit?.windows).toEqual([{ label: "5h", percent, level }]);
  });

  it.each<[string, AccountResult | undefined]>([
    ["nothing read yet", undefined],
    ["a failed read with nothing read before it", { state: "read", outcome: "failed" }],
    ["a CLI the setup refused at read time", { state: "not-checked" }],
    ["a login with no plan limits", read({ type: "kind", kind: "apiKey" })],
    ["a subscription with no window", read(subscription([]))],
    ["a subscription with only other windows", read(subscription([{ usedPercent: 5, windowDurationMins: 60 }, { usedPercent: 6, windowDurationMins: 10080, model: "sonnet" }, { usedPercent: 7 }]))],
  ])("has no line for %s", (_name, result) => {
    expect(homeLimit(source(result), NOW, "UTC")).toBeUndefined();
  });

  it("keeps the numbers read before and adds the failed refresh, in red, when the store noted one", () => {
    const limit = homeLimit(source(read(subscription(WINDOWS)), { failedAt: FAILED_AT }), NOW, "UTC");
    expect(limit?.failed).toBe("11:40");
    const segments = limitSegments(limit as HomeLimit, 11, 200);
    expect(segments.at(-1)).toEqual({ text: "refresh failed 11:40", failed: true });
    expect(segments.map((segment) => segment.text).join("")).toBe("Claude Code  5h 42% (resets 16:30) · week 17% (resets 12/12) · read 10:05 · refresh failed 11:40");
  });
});

describe("limitSegments", () => {
  const full: HomeLimit = {
    provider: "claude-code", read: "23:59", failed: "23:59",
    windows: [{ label: "5h", percent: 100, level: "critical", reset: "23:59" }, { label: "week", percent: 100, level: "critical", reset: "30/12" }],
  };
  const text = (segments: LimitSegment[]): string => segments.map((segment) => segment.text).join("");

  it("colours each share by its level and nothing else: the name, labels, resets, and separators are plain, the read time dim", () => {
    const limit: HomeLimit = { provider: "codex", read: "10:05", windows: [{ label: "5h", percent: 80, level: "high", reset: "16:30" }, { label: "week", percent: 95, level: "critical" }] };
    expect(limitSegments(limit, 11, FRAMED_80)).toEqual([
      { text: "Codex        " }, { text: "5h " }, { text: "80%", level: "high" }, { text: " (resets 16:30)" },
      { text: " · " }, { text: "week " }, { text: "95%", level: "critical" }, { text: " · " }, { text: "read 10:05", dim: true },
    ]);
  });

  it("drops the read time first when the line is too wide, then the reset times in its place, then both, and always keeps the failed refresh: the widest lines at 80 columns", () => {
    expect(text(limitSegments(full, 11, 200))).toBe("Claude Code  5h 100% (resets 23:59) · week 100% (resets 30/12) · read 23:59 · refresh failed 23:59");
    expect(text(limitSegments(full, 11, 86))).toBe("Claude Code  5h 100% (resets 23:59) · week 100% (resets 30/12) · refresh failed 23:59");
    expect(text(limitSegments(full, 11, FRAMED_80))).toBe("Claude Code  5h 100% · week 100% · read 23:59 · refresh failed 23:59");
    expect(text(limitSegments(full, 11, 60))).toBe("Claude Code  5h 100% · week 100% · refresh failed 23:59");
    const noFailure: HomeLimit = { provider: full.provider, windows: full.windows, read: "23:59" };
    expect(text(limitSegments(noFailure, 11, FRAMED_80))).toBe("Claude Code  5h 100% (resets 23:59) · week 100% (resets 30/12)"); // 76 cells with the read time too.
    const below: HomeLimit = { ...noFailure, windows: full.windows.map((window) => ({ ...window, percent: 99 })) };
    expect(text(limitSegments(below, 11, FRAMED_80))).toBe("Claude Code  5h 99% (resets 23:59) · week 99% (resets 30/12) · read 23:59"); // Exactly 74.
  });

  it("cuts what still does not fit, never wraps, and never goes past the width", () => {
    for (let width = 0; width <= 120; width += 1) {
      const segments = limitSegments(full, 11, width);
      expect(text(segments).length, String(width)).toBeLessThanOrEqual(width);
    }
    expect(text(limitSegments(full, 11, 20))).toBe("Claude Code  5h 100%");
    expect(text(limitSegments(full, 11, 19))).toBe("Claude Code  5h 10…");
  });

  it("pads the names to the widest one shown, so the windows line up", () => {
    const codex: HomeLimit = { provider: "codex", windows: [{ label: "5h", percent: 1, level: "low" }] };
    const claude: HomeLimit = { provider: "claude-code", windows: [{ label: "5h", percent: 2, level: "low" }] };
    expect(nameColumn([codex])).toBe(5);
    expect(nameColumn([codex, claude])).toBe(11);
    expect(text(limitSegments(codex, nameColumn([codex, claude]), FRAMED_80))).toBe("Codex        5h 1%");
  });
});
