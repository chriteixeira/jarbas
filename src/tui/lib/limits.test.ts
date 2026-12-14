import { describe, expect, it } from "vitest";
import type { AccountResult } from "../../inventory/account/account-read.js";
import type { Account, UsageWindow } from "../../providers/account.js";
import { STATUS_GAP, STATUS_MIN, homeLimit, limitLevel, limitWarning, resetText, shareStatusRow, widthOf } from "./limits.js";
import type { HomeLimit, HomeLimitWindow, LimitSegment, LimitSource } from "./limits.js";

const NOW = new Date("2026-12-08T12:00:00.000Z");
const seconds = (iso: string): number => Date.parse(iso) / 1000;

describe("the usage limit helpers shared by Home and the overview", () => {
  it("shows the reset in the app's time zone, so the same moment can be today in one zone and tomorrow in another", () => {
    const late = seconds("2026-12-08T23:30:00.000Z");
    expect(resetText(late, NOW, "UTC")).toBe("23:30");
    expect(resetText(late, NOW, "Asia/Tokyo")).toBe("09/12"); // 08:30 on the 9th there, and now is 21:00 on the 8th.
    expect(resetText(undefined, NOW, "UTC")).toBeUndefined();
    expect(resetText(9e15, NOW, "UTC")).toBeUndefined(); // Beyond what a date can hold.
  });

  it("colours by how full it is: green below 80%, amber from 80%, red from 95%", () => {
    expect([0, 79, 80, 94, 95, 100].map(limitLevel)).toEqual(["low", "low", "high", "high", "critical", "critical"]);
  });
});

describe("homeLimit, one CLI's usage limits for Home's table and the Sessions warning", () => {
  const TODAY_1630 = seconds("2026-12-08T16:30:00.000Z");
  const DEC_12 = seconds("2026-12-12T09:00:00.000Z");
  const FAILED_AT = "2026-12-08T11:40:00.000Z";
  const subscription = (limits: UsageWindow[]): Account => ({ type: "subscription", service: "claude", email: "name@example.com", organization: "Org name", plan: "max", limits });
  const read = (account: Account): AccountResult => ({ state: "read", outcome: "read", account });
  const WINDOWS: UsageWindow[] = [
    { usedPercent: 42, windowDurationMins: 300, resetsAt: TODAY_1630 },
    { usedPercent: 17, windowDurationMins: 10080, resetsAt: DEC_12 },
    { usedPercent: 90, windowDurationMins: 10080, model: "opus" },
  ];
  const source = (result: AccountResult | undefined, change: Partial<LimitSource> = {}): LimitSource => ({ provider: "claude-code", result, ...change });

  it("keeps the five-hour window and the weekly one of every model, in the CLI's order, with when each resets", () => {
    expect(homeLimit(source(read(subscription(WINDOWS))), NOW, "UTC")).toEqual({
      provider: "claude-code",
      windows: [{ label: "5h", percent: 42, level: "low", reset: "16:30" }, { label: "week", percent: 17, level: "low", reset: "12/12" }],
    });
  });

  it("never carries the email, the organisation, or the plan", () => {
    const limit = homeLimit(source(read(subscription(WINDOWS)), { failedAt: FAILED_AT }), NOW, "UTC");
    expect(JSON.stringify(limit)).not.toMatch(/example\.com|Org name|max/);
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
  ])("has nothing to show for %s", (_name, result) => {
    expect(homeLimit(source(result), NOW, "UTC")).toBeUndefined();
  });

  it("keeps the numbers read before and notes the time of a failed refresh, when the store noted one", () => {
    const limit = homeLimit(source(read(subscription(WINDOWS)), { failedAt: FAILED_AT }), NOW, "UTC");
    expect(limit?.failed).toBe("11:40");
    expect(limit?.windows.map((window) => window.percent)).toEqual([42, 17]);
    expect(homeLimit(source(read(subscription(WINDOWS)), { failedAt: "not a time" }), NOW, "UTC")).not.toHaveProperty("failed");
  });
});

describe("limitWarning, the usage warning on the Sessions status line", () => {
  const window = (label: string, percent: number, reset?: string): HomeLimitWindow => ({ label, percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) });
  const claude = (...windows: HomeLimitWindow[]): HomeLimit => ({ provider: "claude-code", windows });
  const codex = (...windows: HomeLimitWindow[]): HomeLimit => ({ provider: "codex", failed: "11:40", windows });
  const text = (segments: LimitSegment[]): string => segments.map((segment) => segment.text).join("");

  it("says nothing while every window is below 80%", () => {
    expect(limitWarning([claude(window("5h", 79, "16:30"), window("week", 0))], 200)).toEqual([]);
    expect(limitWarning([], 200)).toEqual([]);
  });

  it("names each window at 80% or more with its CLI, its share in its level's colour and the rest dim, and leaves the others out", () => {
    expect(limitWarning([claude(window("5h", 80, "16:30"), window("week", 42, "12/12"))], 200)).toEqual([
      { text: "Claude Code ", dim: true }, { text: "5h ", dim: true }, { text: "80%", level: "high" }, { text: " (resets 16:30)", dim: true },
    ]);
    expect(limitWarning([claude(window("week", 95))], 200)).toEqual([{ text: "Claude Code ", dim: true }, { text: "week ", dim: true }, { text: "95%", level: "critical" }]);
  });

  it("joins the windows of several CLIs, in order, and never shows a failed refresh", () => {
    const line = text(limitWarning([claude(window("5h", 85, "16:30"), window("week", 81, "12/12")), codex(window("5h", 12), window("week", 99, "13/12"))], 200));
    expect(line).toBe("Claude Code 5h 85% (resets 16:30) · Claude Code week 81% (resets 12/12) · Codex week 99% (resets 13/12)");
    expect(line).not.toMatch(/failed|!|11:40/);
  });

  it("drops every reset time first when it is too wide, then cuts what still does not fit, never past the width", () => {
    const limits = [claude(window("5h", 100, "23:59")), codex(window("week", 100, "30/12"))];
    expect(text(limitWarning(limits, 67))).toBe("Claude Code 5h 100% (resets 23:59) · Codex week 100% (resets 30/12)"); // Exactly 67.
    expect(text(limitWarning(limits, 66))).toBe("Claude Code 5h 100% · Codex week 100%");
    expect(text(limitWarning(limits, 37))).toBe("Claude Code 5h 100% · Codex week 100%"); // Exactly 37.
    expect(text(limitWarning(limits, 36))).toBe("Claude Code 5h 100% · Codex week 10…");
    for (let width = 0; width <= 120; width += 1) expect(text(limitWarning(limits, width)).length, String(width)).toBeLessThanOrEqual(width);
    expect(text(limitWarning(limits, 20))).toBe("Claude Code 5h 100%…"); // The ellipsis says more was cut.
    expect(text(limitWarning(limits, 19))).toBe("Claude Code 5h 100%"); // As on Home: a piece that ends right at the edge gets no ellipsis.
    expect(text(limitWarning(limits, 18))).toBe("Claude Code 5h 10…");
  });
});

describe("shareStatusRow, the width split of the Sessions status row", () => {
  const window = (label: string, percent: number, reset?: string): HomeLimitWindow => ({ label, percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) });
  const claude: HomeLimit = { provider: "claude-code", windows: [window("5h", 85, "16:30")] };
  const codex: HomeLimit = { provider: "codex", windows: [window("week", 96, "13/12")] };
  const limits = [claude, codex];
  const text = (segments: LimitSegment[]): string => segments.map((segment) => segment.text).join("");
  const FULL = "Claude Code 5h 85% (resets 16:30) · Codex week 96% (resets 13/12)"; // 65 cells.
  const SHORT = "Claude Code 5h 85% · Codex week 96%"; // 35 cells.

  it("gives the text what it wants while the whole warning fits beside it with the gap", () => {
    expect(shareStatusRow(20, limits, 20 + STATUS_GAP + 65)).toEqual({ left: 20, warning: limitWarning(limits, 200) });
    expect(text(shareStatusRow(20, limits, 120).warning)).toBe(FULL);
    expect(shareStatusRow(20, limits, 120).left).toBe(20);
  });

  it("cuts the text first, down to its minimum, and keeps the reset times meanwhile", () => {
    expect(shareStatusRow(40, limits, 65 + STATUS_GAP + 30).left).toBe(30);
    const atMinimum = shareStatusRow(40, limits, 65 + STATUS_GAP + STATUS_MIN);
    expect(atMinimum.left).toBe(STATUS_MIN);
    expect(text(atMinimum.warning)).toBe(FULL);
  });

  it("drops the reset times before the text goes under its minimum, and then gives the text what that frees", () => {
    const share = shareStatusRow(60, limits, 65 + STATUS_GAP + STATUS_MIN - 1);
    expect(text(share.warning)).toBe(SHORT);
    expect(share.left).toBe(65 + STATUS_GAP + STATUS_MIN - 1 - STATUS_GAP - 35);
    expect(shareStatusRow(40, limits, 35 + STATUS_GAP + STATUS_MIN)).toEqual({ left: STATUS_MIN, warning: limitWarning(limits, 35) });
  });

  it("drops the text, and cuts the warning as limitWarning does, when the short warning and the minimum do not fit", () => {
    const width = 35 + STATUS_GAP + STATUS_MIN - 1;
    expect(shareStatusRow(40, limits, width)).toEqual({ left: 0, warning: limitWarning(limits, width) });
    expect(text(shareStatusRow(40, limits, width).warning)).toBe(SHORT);
    expect(text(shareStatusRow(40, limits, 20).warning)).toBe("Claude Code 5h 85% …"); // Cut to 20 cells.
    expect(shareStatusRow(40, limits, 0)).toEqual({ left: 0, warning: [] });
  });

  it("keeps a text shorter than the minimum whole when it fits", () => {
    expect(shareStatusRow(5, limits, 65 + STATUS_GAP + 5).left).toBe(5); // Whole warning, whole text.
    const share = shareStatusRow(5, limits, 35 + STATUS_GAP + 5);
    expect(share.left).toBe(5);
    expect(text(share.warning)).toBe(SHORT);
    expect(shareStatusRow(5, limits, 35 + STATUS_GAP + 4).left).toBe(0);
  });

  it("leaves the text the whole width when there is no warning (nothing at 80%, or no limits)", () => {
    const low: HomeLimit = { provider: "claude-code", windows: [window("5h", 79, "16:30")] };
    expect(shareStatusRow(40, [low], 30)).toEqual({ left: 30, warning: [] });
    expect(shareStatusRow(10, [], 30)).toEqual({ left: 10, warning: [] });
  });

  it("never takes more than the width, text, gap, and warning together, at any width from 0 to 120", () => {
    for (const wanted of [1, 5, STATUS_MIN, 40, 200]) {
      for (let width = 0; width <= 120; width += 1) {
        const { left, warning } = shareStatusRow(wanted, limits, width);
        const used = left === 0 ? widthOf(warning) : left + STATUS_GAP + widthOf(warning);
        expect(used, `${String(wanted)} in ${String(width)}`).toBeLessThanOrEqual(width);
        expect(left, `${String(wanted)} in ${String(width)}`).toBeLessThanOrEqual(wanted);
      }
    }
  });
});
