import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliHarness } from "../../test/cli-harness.js";
import { ACCOUNT_JUNK, accountServer, fakeSpawn } from "../../test/fake-codex.js";
import type { FakeChild } from "../../test/fake-codex.js";
import type { SpawnFn } from "../providers/codex/app-server.js";
import type { SessionLister } from "../providers/types.js";
import type { TuiProps } from "../tui/app.js";
import type { TuiResult } from "../tui/screens/sessions/result.js";

const harness = new CliHarness();
beforeEach(async () => { await harness.setup(); });
afterEach(() => harness.teardown());

const CODEX = "/opt/jarbas-test/bin/codex";
const codexLister: SessionLister = { provider: "codex", needsCli: true, detect: async () => ({ cli: "found", path: CODEX }), list: async () => ({ sessions: [], skipped: 0 }) };

/** Runs `jarbas tui` with a fake screen and a fake `codex app-server` spawn, and returns the account read the screen received and what was spawned. */
async function openTui(children: FakeChild[], deps: { accountTimeoutMs?: number } = {}) {
  const runTui = vi.fn<(props: TuiProps) => Promise<TuiResult | undefined>>(async () => undefined);
  const spawn = children.length === 0 ? { spawnProcess: vi.fn<SpawnFn>(() => { throw new Error("must not start"); }), calls: [] as unknown[] } : fakeSpawn(...children);
  await harness.program({ runTui, isTerminal: () => true, listers: [codexLister], codexSpawn: spawn.spawnProcess, ...deps }).parseAsync(["node", "jarbas", "tui"]);
  const props = runTui.mock.calls[0]?.[0];
  if (!props) throw new Error("the screen was not started");
  return { account: (signal = new AbortController().signal) => props.account(signal, "codex"), spawn };
}

describe("jarbas tui, the Codex account read", () => {
  it("starts nothing before a setup is saved, or while Codex is not checked, and reads the setup again each time", async () => {
    const { account, spawn } = await openTui([]);
    expect(await account()).toEqual({ state: "not-checked" });
    await harness.enable(["claude-code"], ["sync", "mcp", "skills"]);
    expect(await account()).toEqual({ state: "not-checked" });
    expect(spawn.spawnProcess).not.toHaveBeenCalled();
  });

  it("reads the account when Codex is checked, with no feature needed, and writes nothing: not the catalog, not the config, not the terminal", async () => {
    await harness.enable(["codex"], []);
    const config = await fs.readFile(harness.configFile, "utf8");
    const catalogBefore = await harness.exists(harness.catalogFile) ? await fs.readFile(harness.catalogFile, "utf8") : undefined;
    harness.stdout = "";
    harness.stderr = "";
    const child = accountServer();
    const { account, spawn } = await openTui([child]);
    const result = await account();
    expect(result).toMatchObject({ state: "read", outcome: "read", account: { type: "chatgpt", email: "name@example.com", workspaceName: "Workspace name" } });
    expect(JSON.stringify(result)).not.toContain(ACCOUNT_JUNK);
    expect(spawn.calls).toEqual([{ command: CODEX, args: ["app-server", "-c", "features.plugins=false"] }]);
    expect(await fs.readFile(harness.configFile, "utf8")).toBe(config);
    const catalogAfter = await harness.exists(harness.catalogFile) ? await fs.readFile(harness.catalogFile, "utf8") : undefined;
    expect(catalogAfter).toBe(catalogBefore);
    expect(`${config}${catalogAfter ?? ""}${harness.stdout}${harness.stderr}`).not.toMatch(/example\.com|Workspace name/);
  });

  it("fails with no text when Codex answers with an error, and stops the child", async () => {
    await harness.enable(["codex"], []);
    const child = accountServer({ error: { code: -32000, message: `${ACCOUNT_JUNK} not logged in` } });
    const { account } = await openTui([child]);
    expect(await account()).toEqual({ state: "read", outcome: "failed" });
    expect(child.exitCode).not.toBeNull();
  });

  it("stops the child when the page is left (the signal is aborted) during the read", async () => {
    await harness.enable(["codex"], []);
    const child = accountServer(undefined, "none");
    const { account } = await openTui([child]);
    const controller = new AbortController();
    const pending = account(controller.signal);
    await vi.waitFor(() => { expect(child.received.map((message) => message.method)).toContain("account/rateLimits/read"); });
    controller.abort();
    expect(await pending).toEqual({ state: "not-checked" }); // The runner drops it anyway.
    await vi.waitFor(() => { expect(child.signals[0]).toBe("SIGTERM"); });
  });

  it("ends a read that outlasts its bound as `failed`, and stops the child", async () => {
    await harness.enable(["codex"], []);
    const child = accountServer(undefined, "none");
    child.exitOnStdinEnd = false;
    const { account } = await openTui([child], { accountTimeoutMs: 200 });
    expect(await account()).toEqual({ state: "read", outcome: "failed" });
    await vi.waitFor(() => { expect(child.signals[0]).toBe("SIGTERM"); });
  });
});
