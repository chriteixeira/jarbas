import { describe, expect, it } from "vitest";
import { providerSchema } from "../catalog/catalog.js";
import { EXPERIMENTAL_LABEL, providerStatus, statusLabel } from "./status.js";

describe("provider status", () => {
  it("has a status for every provider: OpenCode is experimental, the other two are stable", () => {
    expect(providerSchema.options.map((provider) => [provider, providerStatus(provider)])).toEqual([["claude-code", "stable"], ["codex", "stable"], ["opencode", "experimental"]]);
  });

  it("labels an experimental provider with the word `experimental`, and a stable one with nothing", () => {
    expect(EXPERIMENTAL_LABEL).toBe("experimental");
    expect(statusLabel("opencode")).toBe("experimental");
    expect(statusLabel("claude-code")).toBe("");
    expect(statusLabel("codex")).toBe("");
  });
});
