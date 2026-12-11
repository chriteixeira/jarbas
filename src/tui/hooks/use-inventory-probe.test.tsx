import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { McpResult } from "../../inventory/mcp/mcp-read.js";
import type { AreaRead } from "../../inventory/probe.js";
import type { SkillsResult } from "../../inventory/skills/skills-read.js";
import { useInventoryProbe } from "./use-inventory-probe.js";

afterEach(() => { cleanup(); });

const MCP: McpResult = { state: "read", "claude-code": { state: "off" }, codex: { state: "no-file" } };
const SKILLS: SkillsResult = { state: "not-checked" };

type Probe = ReturnType<typeof useInventoryProbe>;

/** The hook in a component that prints its area results, so a test sees what the state holds. */
function draw(skills = vi.fn<AreaRead<SkillsResult>>(async () => SKILLS)) {
  const api: { current?: Probe } = {};
  const mcp = vi.fn(async (): Promise<McpResult> => MCP);
  function Host() {
    const probe = useInventoryProbe(async () => undefined, { mcp, skills }, false);
    api.current = probe;
    return <Text>{JSON.stringify({ mcp: probe.state.mcp, skills: probe.state.skills })}</Text>;
  }
  const view = render(<Host />);
  const probe = (): Probe => { if (!api.current) throw new Error("not drawn"); return api.current; };
  return { ...view, probe, mcp, skills, frame: () => view.lastFrame() ?? "" };
}

describe("useInventoryProbe, an agent's overview", () => {
  it("keeps a result when the overview is left, and stops a read that still runs: the account is not one of its areas (the app's store holds it)", async () => {
    let signal: AbortSignal | undefined;
    const view = draw(vi.fn<AreaRead<SkillsResult>>((abort) => { signal = abort; return new Promise<SkillsResult>(() => undefined); }));
    view.probe().enterAgent("codex", ["mcp", "skills"]);
    await vi.waitFor(() => { expect(view.frame()).toContain("no-file"); });
    expect(view.skills.mock.calls[0]?.[1]).toBe("codex");
    view.probe().leave("agent");
    expect(signal?.aborted).toBe(true);
    expect(view.frame()).toContain("no-file");
    expect(Object.keys(view.probe().state)).not.toContain("account");
  });

  it("starts only the reads the app names", async () => {
    const view = draw();
    view.probe().enterAgent("codex", ["mcp"]);
    await vi.waitFor(() => { expect(view.frame()).toContain("no-file"); });
    expect(view.skills).not.toHaveBeenCalled();
  });
});
