import { describe, expect, it } from "vitest";
import { FEATURES } from "../../config/setup.js";
import type { Feature, SetupChoice } from "../../config/setup.js";
import { AREAS } from "./areas.js";
import { FEATURE_OF_AREA, promptKind, withFeatureOn } from "./turn-on.js";

const choice = (clis: SetupChoice["clis"], features: Feature[]): SetupChoice => ({ clis, features });

describe("promptKind", () => {
  it("asks to turn the feature on when a CLI is checked and the feature is not", () => {
    expect(promptKind(choice(["claude-code"], []), "mcp")).toBe("turn-on");
    expect(promptKind(choice(["codex", "opencode"], ["sync", "skills"]), "mcp")).toBe("turn-on");
  });

  it("says no CLI is checked whenever none is, with the feature on or off", () => {
    expect(promptKind(choice([], []), "sync")).toBe("no-cli");
    expect(promptKind(choice([], ["sync", "mcp", "skills"]), "sync")).toBe("no-cli");
  });

  it("shows the page as it is when a CLI and the feature are checked", () => {
    for (const feature of FEATURES) expect(promptKind(choice(["claude-code"], [...FEATURES]), feature)).toBeUndefined();
  });

  it("looks only at the feature it is asked about", () => {
    const saved = choice(["claude-code"], ["sync"]);
    expect(promptKind(saved, "sync")).toBeUndefined();
    expect(promptKind(saved, "mcp")).toBe("turn-on");
    expect(promptKind(saved, "skills")).toBe("turn-on");
  });

  it("has no prompt before anything was saved: the Setup screen is the one shown", () => {
    for (const feature of FEATURES) expect(promptKind(undefined, feature)).toBeUndefined();
  });
});

describe("withFeatureOn", () => {
  it("adds the feature after the ones that were checked and keeps the CLIs, without changing its input", () => {
    const saved = choice(["codex", "claude-code"], ["skills"]);
    expect(withFeatureOn(saved, "sync")).toEqual({ clis: ["codex", "claude-code"], features: ["skills", "sync"] });
    expect(saved).toEqual({ clis: ["codex", "claude-code"], features: ["skills"] });
  });
});

describe("FEATURE_OF_AREA", () => {
  it("maps Sessions to sync, MCP servers to mcp, and Skills to skills, and Settings and Restore to none (Restore runs only what the user types there)", () => {
    expect(FEATURE_OF_AREA).toEqual({ sessions: "sync", mcp: "mcp", skills: "skills" });
    for (const area of AREAS) expect(area.id === "settings" || area.id === "restore", area.id).toBe(FEATURE_OF_AREA[area.id] === undefined);
  });
});
