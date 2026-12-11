import { describe, expect, it } from "vitest";
import { limitLevel, limitWarning, resetText } from "./limits.js";
import type { HomeLimit, HomeLimitWindow, LimitSegment } from "./limits.js";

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

describe("limitWarning, the usage warning on the Sessions status line", () => {
  const window = (label: string, percent: number, reset?: string): HomeLimitWindow => ({ label, percent, level: limitLevel(percent), ...(reset === undefined ? {} : { reset }) });
  const claude = (...windows: HomeLimitWindow[]): HomeLimit => ({ provider: "claude-code", read: "10:05", windows });
  const codex = (...windows: HomeLimitWindow[]): HomeLimit => ({ provider: "codex", read: "10:06", failed: "11:40", windows });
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

  it("joins the windows of several CLIs, in order, and never shows the read time or a failed refresh", () => {
    const line = text(limitWarning([claude(window("5h", 85, "16:30"), window("week", 81, "12/12")), codex(window("5h", 12), window("week", 99, "13/12"))], 200));
    expect(line).toBe("Claude Code 5h 85% (resets 16:30) · Claude Code week 81% (resets 12/12) · Codex week 99% (resets 13/12)");
    expect(line).not.toMatch(/read|failed|10:05|11:40/);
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
