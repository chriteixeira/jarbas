import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { AccountResult } from "../../inventory/account/account-read.js";
import type { McpResult } from "../../inventory/mcp/mcp-read.js";
import type { SkillsResult } from "../../inventory/skills/skills-read.js";
import { useInventoryProbe } from "./use-inventory-probe.js";

afterEach(() => { cleanup(); });

const ACCOUNT: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "chatgpt", email: "name@example.com", organization: "Workspace name" } };
const MCP: McpResult = { state: "read", "claude-code": { state: "off" }, codex: { state: "no-file" } };
const SKILLS: SkillsResult = { state: "not-checked" };

type Probe = ReturnType<typeof useInventoryProbe>;

/** The hook in a component that prints its area results, so a test sees what the state holds. */
function draw() {
  const api: { current?: Probe } = {};
  const account = vi.fn(async (): Promise<AccountResult> => ACCOUNT);
  const mcp = vi.fn(async (): Promise<McpResult> => MCP);
  function Host() {
    const probe = useInventoryProbe(async () => undefined, { mcp, skills: async () => SKILLS, account }, false);
    api.current = probe;
    return <Text>{JSON.stringify({ account: probe.state.account, mcp: probe.state.mcp })}</Text>;
  }
  const view = render(<Host />);
  const probe = (): Probe => { if (!api.current) throw new Error("not drawn"); return api.current; };
  return { ...view, probe, account, frame: () => view.lastFrame() ?? "" };
}

describe("useInventoryProbe, the account result", () => {
  it("holds the account only while the overview is open: leaving drops it, and the MCP result stays", async () => {
    const view = draw();
    view.probe().enterAgent("codex", ["mcp", "account"]);
    await vi.waitFor(() => { expect(view.frame()).toContain("name@example.com"); });
    expect(view.frame()).toContain("no-file");
    view.probe().leave("agent");
    await vi.waitFor(() => { expect(view.frame()).not.toContain("name@example.com"); });
    expect(view.frame()).not.toContain("Workspace name");
    expect(view.frame()).toContain("no-file");
  });

  it("drops it too when every run is stopped before a handoff", async () => {
    const view = draw();
    view.probe().enterAgent("codex", ["account"]);
    await vi.waitFor(() => { expect(view.frame()).toContain("name@example.com"); });
    await view.probe().stop();
    await vi.waitFor(() => { expect(view.frame()).not.toContain("name@example.com"); });
  });

  it("starts the account read only when the app names it", async () => {
    const view = draw();
    view.probe().enterAgent("codex", ["mcp"]);
    await vi.waitFor(() => { expect(view.frame()).toContain("no-file"); });
    view.probe().enter("mcp");
    expect(view.account).not.toHaveBeenCalled();
  });
});
